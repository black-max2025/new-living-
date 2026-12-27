//! Background and Resource Core. Phase 1: a cancellable job registry, used to prove that progress,
//! cancel and clean-up cross the bridges. The application queues still run in JavaScript.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

pub mod sched;
pub use sched::process as bg_process;

pub const MODULE: &str = "background";
/// Upper bounds so a caller cannot park a thread for ever.
pub const MAX_STEPS: u32 = 1000;
pub const MAX_STEP_MS: u64 = 1000;
pub const MAX_JOBS: usize = 4;

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    Done,
    Cancelled,
}

impl Outcome {
    pub fn as_str(&self) -> &'static str {
        match self {
            Outcome::Done => "done",
            Outcome::Cancelled => "cancelled",
        }
    }
}

#[derive(Clone, Default)]
pub struct Jobs(Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>);

impl Jobs {
    fn map(&self) -> MutexGuard<'_, HashMap<String, Arc<AtomicBool>>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Reserves a job id. The returned handle frees it when dropped, on every exit path.
    pub fn start(&self, id: &str) -> Result<Job, String> {
        if id.is_empty() || id.len() > 64 {
            return Err("bad job id".into());
        }
        let mut map = self.map();
        if map.contains_key(id) {
            return Err("job id already running".into());
        }
        if map.len() >= MAX_JOBS {
            return Err("too many jobs".into());
        }
        let flag = Arc::new(AtomicBool::new(false));
        map.insert(id.to_owned(), flag.clone());
        Ok(Job { id: id.to_owned(), flag, jobs: self.clone() })
    }

    pub fn cancel(&self, id: &str) -> bool {
        self.map().get(id).map(|f| f.store(true, Ordering::SeqCst)).is_some()
    }

    pub fn cancel_all(&self) {
        self.map().values().for_each(|f| f.store(true, Ordering::SeqCst));
    }

    pub fn active(&self) -> usize {
        self.map().len()
    }
}

pub struct Job {
    id: String,
    flag: Arc<AtomicBool>,
    jobs: Jobs,
}

impl Job {
    pub fn run(self, steps: u32, step_ms: u64, mut progress: impl FnMut(u32, u32)) -> Outcome {
        let steps = steps.min(MAX_STEPS);
        for i in 1..=steps {
            if self.flag.load(Ordering::SeqCst) {
                return Outcome::Cancelled;
            }
            std::thread::sleep(Duration::from_millis(step_ms.min(MAX_STEP_MS)));
            progress(i, steps);
        }
        Outcome::Done
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        self.jobs.map().remove(&self.id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_reports_and_frees() {
        let jobs = Jobs::default();
        let mut seen = vec![];
        let out = jobs.start("a").unwrap().run(3, 0, |i, _| seen.push(i));
        assert_eq!((out, seen, jobs.active()), (Outcome::Done, vec![1, 2, 3], 0));
    }

    #[test]
    fn cancel_stops_and_frees() {
        let jobs = Jobs::default();
        let job = jobs.start("a").unwrap();
        assert!(jobs.start("a").is_err());
        assert!(jobs.cancel("a"));
        assert_eq!(job.run(5, 0, |_, _| panic!("ran after cancel")), Outcome::Cancelled);
        assert_eq!(jobs.active(), 0);
        assert!(!jobs.cancel("a"));
    }
}
