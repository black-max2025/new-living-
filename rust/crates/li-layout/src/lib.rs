//! Document Layout Engine: DIR v1, see docs/v4/03-dir-v1.md (Phase 3).
//! Phase 1: the module boundary only. No application function has moved here yet.

/// Name reported by `li_core::info_json`.
pub const MODULE: &str = "layout";

pub mod pdf;
