package com.livingideas.library.core

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.Executors

/** Capacitor face of the Rust core (API v1). Events: "progress" {id, step, total, state}. */
@CapacitorPlugin(name = "LiCore")
class LiCorePlugin : Plugin() {
    private val workers = Executors.newFixedThreadPool(2)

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

    @PluginMethod
    fun cancel(call: PluginCall) = reply(call) { JSObject().put("cancelled", LiCoreNative.cancel(call.getString("id", "")!!)) }

    @PluginMethod
    fun activeJobs(call: PluginCall) = reply(call) { JSObject().put("count", LiCoreNative.activeJobs()) }

    override fun handleOnDestroy() {
        if (LiCoreNative.available) LiCoreNative.cancelAll()
        workers.shutdown()
    }
}
