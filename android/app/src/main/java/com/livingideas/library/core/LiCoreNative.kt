package com.livingideas.library.core

/** JNI side of rust/crates/li-android. Function names and signatures must match it. */
object LiCoreNative {
    interface Listener {
        fun onStep(step: Int, total: Int)
    }

    /** False when the app was built without the Rust libraries; every other feature works as before. */
    val available: Boolean by lazy { runCatching { System.loadLibrary("li_android") }.isSuccess }

    @JvmStatic external fun info(): String
    /** Document Core: JSON request in, JSON reply out. Text only (no images or books cross here). Blocking. */
    @JvmStatic external fun documentProcess(request: String): String
    @JvmStatic external fun ortProbe(library: String): String
    @JvmStatic external fun selfTest(id: String, steps: Int, stepMs: Int, listener: Listener): String
    @JvmStatic external fun cancel(id: String): Boolean
    @JvmStatic external fun cancelAll()
    @JvmStatic external fun activeJobs(): Int

    // Waraqa (official waraqa-rs). Blocking: call from a background thread.
    @JvmStatic external fun waraqaLoad(modelsDir: String, ortLibrary: String, threads: Int): String
    @JvmStatic external fun waraqaRead(png: ByteArray): String
    @JvmStatic external fun waraqaClose()
    @JvmStatic external fun waraqaLoaded(): Boolean
}
