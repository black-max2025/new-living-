//! Peak memory of this process, for the numbers reported next to every page.

/// Highest resident memory of the process so far, in bytes (0 when the platform gives no answer).
pub fn peak_rss_bytes() -> u64 {
    imp()
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn imp() -> u64 {
    std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|s| {
            s.lines()
                .find_map(|l| l.strip_prefix("VmHWM:"))
                .and_then(|v| v.trim().trim_end_matches("kB").trim().parse::<u64>().ok())
        })
        .map_or(0, |kb| kb * 1024)
}

#[cfg(windows)]
fn imp() -> u64 {
    #[repr(C)]
    struct Counters {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn K32GetProcessMemoryInfo(process: isize, counters: *mut Counters, cb: u32) -> i32;
    }
    // SAFETY: plain Win32 calls with a correctly sized, zero-initialised structure.
    unsafe {
        let mut c: Counters = std::mem::zeroed();
        c.cb = std::mem::size_of::<Counters>() as u32;
        if K32GetProcessMemoryInfo(GetCurrentProcess(), &mut c, c.cb) != 0 {
            c.peak_working_set_size as u64
        } else {
            0
        }
    }
}

#[cfg(not(any(target_os = "linux", target_os = "android", windows)))]
fn imp() -> u64 {
    0
}
