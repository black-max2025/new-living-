package com.livingideas.library.core

import android.content.Context
import android.webkit.WebView
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/**
 * Trusted native side of the security engine (Phase 8+).
 *
 *  - The trust keys come from the signed APK (assets/public/security-keys.json) and are pinned in the Rust engine once, at start; the page cannot supply or replace them.
 *  - The security state lives in a file in app-private storage written only here (atomic rename, one backup); the page never stores or imports it.
 *  - The page reaches the engine through ONE channel, a WebMessageListener restricted to this app's own origin, and only requests from the main frame of that origin are
 *    accepted (sourceOrigin and isMainFrame are checked here, not in JavaScript). A frame inside the page, such as a book, never passes. The general Capacitor plugin channel
 *    is tagged "page" and the engine refuses every security operation arriving that way.
 *  - Size is bounded (64 KB per message) and the Rust gate rate-limits and allow-lists the operations; unknown operations are refused.
 * Where the installed WebView cannot offer WebMessageListener the channel is simply not created: there is NO wider fallback bridge, and the engine stays unreachable from the page
 * (book isolation then rests on the CSP alone; the dashboard shows the limited state).
 */
object LiSecurityBroker {
    private const val MAIN = "\u0001main\u0001"
    private const val MAX_BYTES = 64 * 1024
    private val io = Executors.newSingleThreadExecutor()
    private val MUTATING = setOf("sec_event", "sec_heal", "sec_component", "sec_safe", "sec_rules_commit", "sec_scan", "sec_scan_done")
    @Volatile private var dir: File? = null
    @Volatile private var ready = false
    private var saveQueued = false

    private fun op(o: String, extra: JSONObject = JSONObject()): JSONObject =
        JSONObject(LiCoreNative.documentProcess(extra.put("op", o).toString()))   // untagged = native caller

    private fun asset(ctx: Context, name: String): JSONObject? =
        try { JSONObject(ctx.assets.open("public/$name").bufferedReader().use { it.readText() }) } catch (e: Exception) { null }

    private fun read(f: File): JSONObject? = try { if (f.exists()) JSONObject(f.readText()) else null } catch (e: Exception) { null }

    @Synchronized
    fun init(ctx: Context) {
        if (ready) return
        try {
            val d = File(ctx.filesDir, "li-sec").apply { mkdirs() }; dir = d
            val keys = asset(ctx, "security-keys.json")?.optJSONArray("keys") ?: JSONArray()
            op("sec_pin", JSONObject().put("keys", keys))
            val min = asset(ctx, "security-config.json")?.optLong("minRulesVersion", 1) ?: 1
            if (min > 1) op("sec_floor", JSONObject().put("min", min))
            val st = read(File(d, "state.json")) ?: read(File(d, "state.json.bak"))
            if (st != null) op("sec_import", JSONObject().put("state", st).put("keys", keys))   // rules inside are re-verified against the pinned keys
            ready = true
        } catch (e: Throwable) { android.util.Log.w("LiSec", "security engine unavailable: " + e.message) }
    }

    /** One request from the verified main frame. Returns the JSON reply (always a JSON object). */
    fun handle(json: String): String {
        if (!ready) return "{\"ok\":false,\"error\":\"engine-unavailable\"}"
        if (json.length > MAX_BYTES) return "{\"ok\":false,\"error\":\"too-large\"}"
        return try {
            val name = JSONObject(json).optString("op")
            val out = LiCoreNative.documentProcess(MAIN + json)
            if (name in MUTATING) queueSave()
            out
        } catch (e: Throwable) { "{\"ok\":false,\"error\":\"bad-request\"}" }
    }

    private fun queueSave() {
        synchronized(this) { if (saveQueued) return; saveQueued = true }
        io.execute {
            try { Thread.sleep(1000) } catch (e: InterruptedException) { }
            synchronized(this) { saveQueued = false }
            try {
                val d = dir ?: return@execute
                val s = op("sec_export")
                if (s.optInt("v") != 1) return@execute
                val f = File(d, "state.json"); val t = File(d, "state.json.tmp")
                t.writeText(s.toString())
                if (f.exists()) f.copyTo(File(d, "state.json.bak"), overwrite = true)
                if (!t.renameTo(f)) { t.delete() }
            } catch (e: Throwable) { }
        }
    }

    /** Creates window.LiSecBridge for the app's own origin only. Returns false when the WebView cannot do it (no wider fallback is created). */
    /** Native-originated event (untagged = native caller): logged by the engine, never able to stop a component (unknown types are log-only). */
    fun nativeEvent(type: String, detail: String) {
        if (!ready) return
        io.execute { try { op("sec_event", JSONObject().put("type", type).put("component", "native-bridge").put("detail", detail)); queueSave() } catch (_: Throwable) {} }
    }

    fun install(web: WebView, origin: String): Boolean {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return false
        return try {
            WebViewCompat.addWebMessageListener(web, "LiSecBridge", setOf(origin)) { _, message: WebMessageCompat, sourceOrigin, isMainFrame, reply ->
                val data = message.data
                if (!isMainFrame || sourceOrigin.toString() != origin || data == null) {
                    reply.postMessage("{\"ok\":false,\"error\":\"untrusted-sender\"}")
                } else {
                    // {"i":<id>,"q":{...request...}} -> {"i":<id>,"r":{...reply...}}; work happens off the UI thread
                    io.execute {
                        val out = try {
                            val m = JSONObject(data); val id = m.opt("i")
                            JSONObject().put("i", id).put("r", JSONObject(handle(m.getJSONObject("q").toString()))).toString()
                        } catch (e: Throwable) { "{\"ok\":false,\"error\":\"bad-request\"}" }
                        reply.postMessage(out)
                    }
                }
            }
            true
        } catch (e: Throwable) { false }
    }
}
