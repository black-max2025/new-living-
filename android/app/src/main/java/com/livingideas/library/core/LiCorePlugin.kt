package com.livingideas.library.core

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** Capacitor face of the Rust core (API v1). Events: "progress" {id, step, total, state}. */
@CapacitorPlugin(name = "LiCore")
class LiCorePlugin : Plugin() {
    private val workers = Executors.newFixedThreadPool(2)

    // Waraqa runs one page at a time on its own thread; the models are released after a quiet period (phones have little memory).
    private val waraqaThread = Executors.newSingleThreadScheduledExecutor()
    private var idleClose: ScheduledFuture<*>? = null
    private val maxPageBytes = 16 * 1024 * 1024
    private val modelNames = listOf("lines.onnx", "v1.onnx")

    /** The model files ship inside the APK (web assets); they are copied once to app storage because native code reads real files. */
    private fun modelsDir(): File {
        val dir = File(context.filesDir, "li-waraqa").apply { mkdirs() }
        val installed = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
        for (name in modelNames) {
            val target = File(dir, name)
            if (target.exists() && target.lastModified() >= installed) continue // already copied by this version of the app
            val part = File(dir, "$name.part")
            context.assets.open("public/waraqa/models/$name").use { input -> part.outputStream().use { input.copyTo(it) } }
            if (!part.renameTo(target)) { part.delete(); throw java.io.IOException("cannot store $name") }
        }
        return dir
    }

    /** waraqa-rs resolves an explicit runtime path to a real file: the library the APK installed in the app's native directory. */
    private fun ortLibrary(): String = File(context.applicationInfo.nativeLibraryDir, "libonnxruntime.so").absolutePath

    private fun scheduleIdleClose() {
        idleClose?.cancel(false)
        idleClose = waraqaThread.schedule({ LiCoreNative.waraqaClose() }, 30, TimeUnit.SECONDS)
    }

    private fun onWaraqa(call: PluginCall, work: () -> JSObject) {
        waraqaThread.execute {
            idleClose?.cancel(false)
            try { reply(call, work) } finally { scheduleIdleClose() }
        }
    }

    private fun reply(call: PluginCall, work: () -> JSObject) {
        if (!LiCoreNative.available) {
            call.unavailable("Rust core is not in this build")
            return
        }
        try {
            call.resolve(work())
        } catch (e: Throwable) {
            call.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    private fun event(id: String, step: Int, total: Int, state: String) {
        notifyListeners("progress", JSObject().put("id", id).put("step", step).put("total", total).put("state", state))
    }

    @PluginMethod
    fun info(call: PluginCall) = reply(call) { JSObject(LiCoreNative.info()) }

    /** Document Core. `json` is a request object serialised as text; the reply is `{json}` (text). Runs off the UI thread. */
    @PluginMethod
    fun docProcess(call: PluginCall) {
        val json = call.getString("json") ?: return call.reject("json is required")
        // Phase 8: the page may use the security engine to report and ask, never to reset or downgrade it
        val op = try { JSONObject(json).optString("op") } catch (e: Exception) { return call.reject("bad request") }
        if (op in BLOCKED_OPS) return call.reject("op-not-allowed")
        workers.execute { reply(call) { JSObject().put("json", LiCoreNative.documentProcess(json)) } }
    }

    private val BLOCKED_OPS = setOf("sec_reset", "sec_rules_rollback", "bg_reset")

    /** The soname resolves inside the app's own native libraries (the official ONNX Runtime AAR). */
    @PluginMethod
    fun ortProbe(call: PluginCall) {
        workers.execute { reply(call) { JSObject(LiCoreNative.ortProbe("libonnxruntime.so")) } }
    }

    @PluginMethod
    fun selfTest(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("id is required")
        val steps = call.getInt("steps", 10)!!
        val stepMs = call.getInt("stepMs", 20)!!
        workers.execute {
            reply(call) {
                var last = 0
                val state = LiCoreNative.selfTest(id, steps, stepMs, object : LiCoreNative.Listener {
                    override fun onStep(step: Int, total: Int) {
                        last = step
                        event(id, step, total, "running")
                    }
                })
                event(id, last, steps, state)
                JSObject().put("state", state)
            }
        }
    }

    /** Verifies the model files (size + SHA-256 inside the Rust crate) and loads Waraqa. */
    @PluginMethod
    fun waraqaLoad(call: PluginCall) = onWaraqa(call) {
        val threads = call.getInt("threads", 2)!!
        JSObject(LiCoreNative.waraqaLoad(modelsDir().absolutePath, ortLibrary(), threads))
    }

    /** `png`: one page as a lossless PNG, base64 (Capacitor 6 has no binary channel). Bounded and read at once, page by page. */
    @PluginMethod
    fun waraqaPage(call: PluginCall) = onWaraqa(call) {
        val text = call.getString("png") ?: throw IllegalArgumentException("png is required")
        if (text.length > maxPageBytes / 3 * 4 + 8) throw IllegalArgumentException("page image too large")
        val bytes = Base64.decode(text, Base64.NO_WRAP)
        if (!LiCoreNative.waraqaLoaded()) LiCoreNative.waraqaLoad(modelsDir().absolutePath, ortLibrary(), call.getInt("threads", 2)!!)
        JSObject(LiCoreNative.waraqaRead(bytes))
    }

    @PluginMethod
    fun waraqaClose(call: PluginCall) = onWaraqa(call) {
        LiCoreNative.waraqaClose()
        JSObject().put("closed", true)
    }

    @PluginMethod
    fun cancel(call: PluginCall) = reply(call) { JSObject().put("cancelled", LiCoreNative.cancel(call.getString("id", "")!!)) }

    @PluginMethod
    fun activeJobs(call: PluginCall) = reply(call) { JSObject().put("count", LiCoreNative.activeJobs()) }

    override fun handleOnDestroy() {
        if (LiCoreNative.available) LiCoreNative.cancelAll()
        if (LiCoreNative.available) LiCoreNative.waraqaClose()
        waraqaThread.shutdown()
        workers.shutdown()
    }
}
