package com.livingideas.library.core

import android.webkit.WebView
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors

/**
 * The ONLY way page JavaScript reaches the phone's privileged functions (speech, translation packs, file export, notifications, screenshots, printing, window bars).
 *
 * There is no addJavascriptInterface for these functions any more (it is injected into EVERY frame of the page, including imported book content, and cannot tell them apart).
 * Instead this is an AndroidX WebKit WebMessageListener registered for the app's own origin:
 *  - the WebView itself only creates the channel object in frames whose origin matches, and tells us whether the sender is the main frame;
 *  - we refuse anything that is not (main frame && exact app origin);
 *  - a session token handed out by this gate in answer to a main-frame "hello" must accompany every message, and a strictly rising sequence number rejects replays;
 *  - only the methods in SPEC exist; every argument is checked for count, type and size; heavy methods are rate limited; anything else is dropped;
 *  - if the WebView has no WebMessageListener the channel is NOT created and the functions are unavailable (fail closed; there is no wider fallback).
 * Book frames additionally run in an opaque origin on Android (see platform-android.js), so they never even get the channel object.
 * Decisions that are not about the Android permission boundary (what is dangerous content) stay in the Rust security engine.
 */
object LiNativeGate {
    /** What the activity offers; called on a worker thread, in order. */
    interface Api { fun call(m: String, a: JSONArray): Any? }

    const val NAME = "LiNativeBridge"
    private const val MAX_MSG = 16_000_000
    private val rnd = SecureRandom()
    private val worker = Executors.newSingleThreadExecutor()

    // spec: one entry per argument: s:<max chars> | b | i | d (finite number). Method name -> spec.
    private val SPEC: Map<String, String> = mapOf(
        "blockMenu" to "b", "bars" to "s:16,s:16,b", "init" to "", "voices" to "",
        "speak" to "s:64,s:20000,s:16,s:128,d,d", "speakBatch" to "s:262144,b", "ttsCmd" to "s:16", "ttsMeta" to "s:300,s:300", "ttsActive" to "",
        "translate" to "s:64,s:60000,s:16,s:16", "cancelPending" to "s:40000", "trStats" to "", "trStatsReset" to "", "setConc" to "i", "sleepTimer" to "i", "sleepLeft" to "",
        "packs" to "", "packGet" to "s:16", "packDel" to "s:16", "audioSession" to "s:300,b,i,i", "keepAlive" to "b,s:300,s:300,i", "screenshot" to "",
        "kaStopped" to "", "online" to "", "setOnline" to "b", "printHtml" to "s:12000000,s:100", "stop" to "",
        "expOpen" to "s:200,s:100", "expWrite" to "s:8000000", "expPatch" to "d,s:8000000", "expClose" to "b", "synthWav" to "s:64,s:20000,s:128,d,s:16",
    )
    // minimum milliseconds between two calls of the same method (they open dialogs, services or heavy work)
    private val GAP = mapOf("screenshot" to 1500L, "printHtml" to 2000L, "expOpen" to 800L, "packGet" to 800L, "packDel" to 800L, "keepAlive" to 150L, "snap" to 150L)

    @Volatile private var token: String? = null
    private var last = 0L
    private var winStart = 0L
    private var winCount = 0
    private val lastAt = HashMap<String, Long>()
    private var denyLogAt = 0L
    @Volatile var denied = 0L; private set
    /** Test hook: lets a test pretend that the installed WebView lacks WebMessageListener. Production always asks the WebView. */
    internal var featureCheck: () -> Boolean = { WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) }

    @Synchronized internal fun resetForTest() { token = null; last = 0; winStart = 0; winCount = 0; lastAt.clear(); denyLogAt = 0; denied = 0 }

    sealed class V { object Ok : V(); class No(val why: String) : V() }

    /** Pure check of the part that does not depend on arguments: who is asking. */
    fun sender(isMainFrame: Boolean, sourceOrigin: String, appOrigin: String): V =
        if (!isMainFrame) V.No("sub-frame") else if (sourceOrigin != appOrigin) V.No("origin") else V.Ok

    private fun newToken(): String { val b = ByteArray(16); rnd.nextBytes(b); return b.joinToString("") { "%02x".format(it) } }

    private fun same(a: String?, b: String?): Boolean =
        a != null && b != null && MessageDigest.isEqual(a.toByteArray(), b.toByteArray())

    /** Validates one argument list against the spec. */
    fun argsOk(spec: String, a: JSONArray): Boolean {
        val t = if (spec.isEmpty()) emptyList() else spec.split(",")
        if (a.length() != t.size) return false
        for (i in t.indices) {
            val x = a.opt(i); val k = t[i]
            when {
                k.startsWith("s:") -> if (x !is String || x.length > k.substring(2).toInt()) return false
                k == "b" -> if (x !is Boolean) return false
                k == "i" -> if (x !is Number || x.toDouble().let { it.isNaN() || it.isInfinite() || it != Math.rint(it) || Math.abs(it) > 1.0e9 }) return false
                k == "d" -> if (x !is Number || x.toDouble().let { it.isNaN() || it.isInfinite() }) return false
                else -> return false
            }
        }
        return true
    }

    private fun logDenied(why: String) {
        denied++
        val n = System.currentTimeMillis()
        if (n - denyLogAt < 5000) return
        denyLogAt = n
        try { LiSecurityBroker.nativeEvent("native-denied", why) } catch (_: Throwable) {}
    }

    /** One incoming message after the sender check. Returns a reply (or null) and may schedule work. */
    @Synchronized
    internal fun accept(data: String, api: Api, reply: (String) -> Unit) {
        if (data.length > MAX_MSG) { logDenied("size"); return }
        val m = try { JSONObject(data) } catch (e: Throwable) { logDenied("json"); return }
        if (m.optInt("h", 0) == 1) {                       // new session: a page (re)load asks for a token; the old one stops working
            val t = newToken(); token = t; last = 0; reply(JSONObject().put("hello", t).toString()); return
        }
        val s = m.optLong("s", -1)
        if (!same(token, m.optString("t", null)) || s <= last) {
            logDenied(if (token == null) "no-session" else if (s <= last) "replay" else "token")
            reply("{\"x\":\"token\"}"); return
        }
        last = s
        val now = System.currentTimeMillis()
        if (now - winStart > 1000) { winStart = now; winCount = 0 }
        if (++winCount > 400) { logDenied("rate"); return }
        val name = m.optString("m", "")
        val a = m.optJSONArray("a") ?: JSONArray()
        if (name == "snap") {
            if (now - (lastAt["snap"] ?: 0L) < (GAP["snap"] ?: 0L)) return
            lastAt["snap"] = now
            worker.execute { try { reply(JSONObject().put("snap", snapshot(api)).toString()) } catch (_: Throwable) {} }; return
        }
        val spec = SPEC[name]
        if (spec == null || !argsOk(spec, a)) { logDenied("method"); return }
        val gap = GAP[name]
        if (gap != null) { if (now - (lastAt[name] ?: 0L) < gap) return; lastAt[name] = now }
        worker.execute {
            try {
                val r = api.call(name, a)
                if ((name == "expWrite" || name == "expPatch") && r == false) reply(JSONObject().put("w", 0).put("s", s).toString())
            } catch (_: Throwable) {}
        }
    }

    private fun snapshot(api: Api): JSONObject = JSONObject()
        .put("voices", api.call("voices", JSONArray()) as? String ?: "[]")
        .put("trStats", api.call("trStats", JSONArray()) as? String ?: "{}")
        .put("ttsActive", api.call("ttsActive", JSONArray()) == true)
        .put("sleepLeft", (api.call("sleepLeft", JSONArray()) as? Int) ?: 0)
        .put("online", api.call("online", JSONArray()) != false)
        .put("kaStopped", api.call("kaStopped", JSONArray()) == true)   // read-and-clear on the native side

    /** Registers the listener. Returns false (and registers nothing) when the WebView cannot enforce frame + origin. */
    fun install(web: WebView, origin: String, api: Api): Boolean {
        if (!featureCheck()) return false
        return try {
            WebViewCompat.addWebMessageListener(web, NAME, setOf(origin)) { _, message: WebMessageCompat, sourceOrigin, isMainFrame, replyProxy ->
                val data = message.data
                val v = sender(isMainFrame, sourceOrigin.toString(), origin)
                if (data == null || v is V.No) { logDenied((v as? V.No)?.why ?: "data"); return@addWebMessageListener }
                accept(data, api) { out -> try { replyProxy.postMessage(out) } catch (_: Throwable) {} }
            }
            true
        } catch (e: Throwable) { false }
    }
}
