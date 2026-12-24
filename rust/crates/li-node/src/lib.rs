//! Node-API bridge for Electron's main process. It never loads ONNX Runtime: the app's
//! onnxruntime-node (1.21) lives in Node processes, so 1.31 is kept in the sidecar.

use std::sync::OnceLock;

use napi::bindgen_prelude::*;
use napi::threadsafe_function::{ErrorStrategy, ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi_derive::napi;

fn jobs() -> &'static li_core::Jobs {
    static JOBS: OnceLock<li_core::Jobs> = OnceLock::new();
    JOBS.get_or_init(Default::default)
}

#[napi]
pub fn info() -> String {
    li_core::info_json()
}

/// Document Core (EPUB assembly, sanitizer, Markdown, text structure, layout): JSON in, JSON out.
#[napi]
pub fn document_process(request: String) -> Result<String> {
    li_core::document_process(&request).map_err(Error::from_reason)
}

/// Starts a self-test job on its own thread. `on_event(step, total, state)`; the last call has a
/// state of "done" or "cancelled".
#[napi]
pub fn self_test(
    id: String,
    steps: u32,
    step_ms: u32,
    on_event: ThreadsafeFunction<(u32, u32, String), ErrorStrategy::Fatal>,
) -> Result<()> {
    let job = jobs().start(&id).map_err(Error::from_reason)?;
    std::thread::Builder::new()
        .name("li-selftest".into())
        .spawn(move || {
            let mut last = 0;
            let outcome = job.run(steps, step_ms.into(), |i, n| {
                last = i;
                on_event.call((i, n, "running".to_owned()), ThreadsafeFunctionCallMode::NonBlocking);
            });
            on_event.call((last, steps, outcome.as_str().to_owned()), ThreadsafeFunctionCallMode::NonBlocking);
        })
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(())
}

#[napi]
pub fn cancel(id: String) -> bool {
    jobs().cancel(&id)
}

#[napi]
pub fn cancel_all() {
    jobs().cancel_all()
}

#[napi]
pub fn active_jobs() -> u32 {
    jobs().active() as u32
}
