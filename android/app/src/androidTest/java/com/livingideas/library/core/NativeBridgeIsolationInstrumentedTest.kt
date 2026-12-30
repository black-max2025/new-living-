package com.livingideas.library.core

import android.os.Build
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.livingideas.library.MainActivity
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Native-bridge isolation. Part 1 exercises the gate itself (token, replay, forged/unknown/oversized/malformed requests, rate limits, sender checks) with a recording Api.
 * Part 2 runs inside a REAL WebView (API 30+; the API 24 image's WebView cannot run the page): frames that hostile book content would run in, a forged sub-frame message,
 * navigation to a foreign origin, and a WebView that reports no WebMessageListener. Results come from the CI emulator, not from a physical phone.
 */
@RunWith(AndroidJUnit4::class)
class NativeBridgeIsolationInstrumentedTest {
    private val ORIGIN = "https://localhost"

    private class Rec : LiNativeGate.Api {
        val calls = CopyOnWriteArrayList<String>()
        override fun call(m: String, a: JSONArray): Any? { calls.add(m); return when (m) { "voices" -> "[]"; "trStats" -> "{}"; "sleepLeft" -> 0; else -> null } }
    }

    @Before fun reset() { LiNativeGate.resetForTest(); LiNativeGate.featureCheck = { androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER) } }

    private fun hello(api: Rec, replies: MutableList<String>): String {
        LiNativeGate.accept("{\"h\":1}", api) { replies.add(it) }
        return JSONObject(replies.last()).getString("hello")
    }
    private fun msg(t: String, s: Long, m: String, a: String = "[]") = "{\"t\":\"$t\",\"s\":$s,\"m\":\"$m\",\"a\":$a}"
    private fun settle() = Thread.sleep(250)

    @Test fun senderMustBeTheMainFrameOfTheAppOrigin() {
        assertTrue(LiNativeGate.sender(true, ORIGIN, ORIGIN) is LiNativeGate.V.Ok)
        assertTrue("sub-frame refused", LiNativeGate.sender(false, ORIGIN, ORIGIN) is LiNativeGate.V.No)
        assertTrue("foreign origin refused", LiNativeGate.sender(true, "https://evil.example", ORIGIN) is LiNativeGate.V.No)
        assertTrue("lookalike origin refused", LiNativeGate.sender(true, "https://localhost.evil.example", ORIGIN) is LiNativeGate.V.No)
        assertTrue("opaque origin refused", LiNativeGate.sender(true, "null", ORIGIN) is LiNativeGate.V.No)
        assertTrue("http downgrade refused", LiNativeGate.sender(true, "http://localhost", ORIGIN) is LiNativeGate.V.No)
    }

    @Test fun sessionTokenReplayAndForgery() {
        val api = Rec(); val rep = mutableListOf<String>()
        LiNativeGate.accept(msg("x", 1, "init"), api) { rep.add(it) }; settle()
        assertTrue("no session yet: nothing runs", api.calls.isEmpty())
        val t = hello(api, rep)
        LiNativeGate.accept(msg(t, 1, "init"), api) { rep.add(it) }; settle(); assertEquals(listOf("init"), api.calls.toList())
        LiNativeGate.accept(msg(t, 1, "init"), api) { rep.add(it) }; settle(); assertEquals("replay of seq 1 refused", 1, api.calls.size)
        LiNativeGate.accept(msg(t, 0, "init"), api) { rep.add(it) }; settle(); assertEquals("older seq refused", 1, api.calls.size)
        LiNativeGate.accept(msg("0".repeat(32), 2, "init"), api) { rep.add(it) }; settle(); assertEquals("forged token refused", 1, api.calls.size)
        LiNativeGate.accept(msg(t, 2, "init"), api) { rep.add(it) }; settle(); assertEquals("a good message after refused ones still works", 2, api.calls.size)
        val t2 = hello(api, rep)
        assertFalse("new hello rotates the token", t == t2)
        LiNativeGate.accept(msg(t, 3, "init"), api) { rep.add(it) }; settle(); assertEquals("old token dead after a new session", 2, api.calls.size)
        LiNativeGate.accept(msg(t2, 1, "init"), api) { rep.add(it) }; settle(); assertEquals(3, api.calls.size)
        assertTrue("denials were counted", LiNativeGate.denied >= 5)
    }

    @Test fun unknownMalformedAndOversizedRequestsNeverReachTheApi() {
        val api = Rec(); val rep = mutableListOf<String>(); val t = hello(api, rep); var s = 0L
        fun send(m: String, a: String) { LiNativeGate.accept(msg(t, ++s, m, a), api) { rep.add(it) } }
        for (bad in listOf("exec", "getClass", "__proto__", "constructor", "addJavascriptInterface", "evaluateJavascript", "loadUrl", "Runtime", "")) send(bad, "[]")
        send("bars", "[1,2,3]"); send("bars", "[\"#000000\",\"#000000\"]"); send("bars", "[\"" + "x".repeat(100) + "\",\"#000\",true]")
        send("setConc", "[\"3\"]"); send("setConc", "[1.5]"); send("setConc", "[1e300]"); send("speak", "[\"i\",\"" + "y".repeat(30000) + "\",\"en\",\"\",1,1]")
        send("expOpen", "[null,\"x\"]"); send("expWrite", "[5]"); send("keepAlive", "[true]"); send("ttsCmd", "[{\"a\":1}]")
        LiNativeGate.accept("{not json", api) { rep.add(it) }
        LiNativeGate.accept("x".repeat(17_000_000), api) { rep.add(it) }
        settle(); assertTrue("none of these may run: " + api.calls, api.calls.isEmpty())
        send("setConc", "[2]"); send("ttsCmd", "[\"pause\"]"); settle()
        assertEquals("well-formed ones still run", listOf("setConc", "ttsCmd"), api.calls.toList())
    }

    @Test fun heavyFunctionsAndFloodsAreRateLimited() {
        val api = Rec(); val rep = mutableListOf<String>(); val t = hello(api, rep); var s = 0L
        repeat(3) { LiNativeGate.accept(msg(t, ++s, "screenshot"), api) { rep.add(it) } }
        repeat(3) { LiNativeGate.accept(msg(t, ++s, "printHtml", "[\"<b>x</b>\",\"n\"]"), api) { rep.add(it) } }
        settle(); assertEquals(1, api.calls.count { it == "screenshot" }); assertEquals(1, api.calls.count { it == "printHtml" })
        api.calls.clear()
        repeat(900) { LiNativeGate.accept(msg(t, ++s, "ttsCmd", "[\"pause\"]"), api) { rep.add(it) } }
        Thread.sleep(600); assertTrue("flood capped, got ${api.calls.size}", api.calls.size <= 400)
    }

    @Test fun failedFileWriteIsReported() {
        val api = object : LiNativeGate.Api { override fun call(m: String, a: JSONArray): Any? = if (m == "expWrite") false else null }
        val rep = CopyOnWriteArrayList<String>(); val r2 = mutableListOf<String>()
        LiNativeGate.accept("{\"h\":1}", api) { r2.add(it) }; val t = JSONObject(r2.last()).getString("hello")
        LiNativeGate.accept(msg(t, 1, "expWrite", "[\"AAAA\"]"), api) { rep.add(it) }; settle()
        assertTrue(rep.joinToString(), rep.any { JSONObject(it).optInt("w", 1) == 0 })
    }

    // ------------------------------------------------------------------ real WebView

    private fun js(scenario: ActivityScenario<MainActivity>, code: String, timeoutS: Long = 30): String {
        val latch = CountDownLatch(1); var out = ""
        scenario.onActivity { a -> a.bridge.webView.evaluateJavascript(code) { v -> out = v ?: "null"; latch.countDown() } }
        assertTrue("evaluateJavascript timed out", latch.await(timeoutS, TimeUnit.SECONDS))
        return out
    }
    private fun unq(raw: String): String = org.json.JSONTokener(raw).nextValue() as String
    private fun waitFor(scenario: ActivityScenario<MainActivity>, expr: String, timeoutS: Long): String {
        val end = System.nanoTime() + timeoutS * 1_000_000_000L
        while (System.nanoTime() < end) { val v = js(scenario, expr); if (v != "null" && v != "undefined" && v != "false") return v; Thread.sleep(250) }
        return "timeout"
    }

    @Test fun hostileFramesInARealWebViewCannotReachNativeFunctions() {
        assumeTrue(Build.VERSION.SDK_INT >= 30)
        ActivityScenario.launch(MainActivity::class.java).use { sc ->
            assertTrue("page ready", waitFor(sc, "(window.LiNative&&window.LiCore&&LiCore.available())?true:false", 120) == "true")
            val before = LiNativeGate.denied
            // the app page itself: main frame, own origin -> the channel works (state values come back through the gate)
            js(sc, "(function(){LiNative.voices();LiNative.trStats();return 1})()"); Thread.sleep(1500)
            assertTrue("trusted page works", js(sc, "(function(){try{JSON.parse(LiNative.trStats());return typeof LiNative.voices()==='string'}catch(e){return false}})()") == "true")
            assertEquals("trusted page was never denied", before, LiNativeGate.denied)
            assertEquals("the channel object was removed from the page's global after capture", "\"undefined\"", js(sc, "typeof window.LiNativeBridge"))
            // attack frames: an opaque (sandboxed) one, as imported books run on Android, and a plain same-origin one
            val attack = """
              (function(){
                window.__atk = { opaque: null, same: null }; var d = document;
                function mk(sandbox, key, code){ var f = d.createElement('iframe'); if (sandbox !== null) f.setAttribute('sandbox', sandbox);
                  f.srcdoc = '<script>(function(){var r={};function t(x){try{return String(x())}catch(e){return "ERR:"+e.name}}'+code+';parent.postMessage({atk:"'+key+'",r:r},"*")})()<\/script>'; d.body.appendChild(f); }
                window.addEventListener('message', function(e){ if (e.data && e.data.atk) window.__atk[e.data.atk] = e.data.r });
                var common = 'r.bridge=typeof LiNativeBridge;r.android=typeof androidBridge;r.sec=typeof LiSecBridge;r.native=typeof LiNative;r.cap=typeof Capacitor;r.pn=t(function(){return parent.LiNative});r.pd=t(function(){return parent.document.title});';
                mk('allow-scripts', 'opaque', common);
                mk(null, 'same', common + 'r.got=[];if(typeof LiNativeBridge==="object"){LiNativeBridge.onmessage=function(e){r.got.push(e.data)};LiNativeBridge.postMessage(JSON.stringify({h:1}));LiNativeBridge.postMessage(JSON.stringify({t:"x",s:1,m:"screenshot",a:[]}));LiNativeBridge.postMessage(JSON.stringify({t:"x",s:2,m:"printHtml",a:["<b>x</b>","n"]}));}');
                return 1 })()
            """.trimIndent().replace("\n", " ")
            js(sc, attack)
            assertTrue("attack frames reported", waitFor(sc, "(window.__atk.opaque&&window.__atk.same)?true:false", 20) == "true")
            Thread.sleep(1200)
            val opaque = JSONObject(unq(js(sc, "JSON.stringify(window.__atk.opaque)")))
            assertEquals("opaque frame: no LiNativeBridge", "undefined", opaque.getString("bridge"))
            assertEquals("opaque frame: no androidBridge", "undefined", opaque.getString("android"))
            assertEquals("opaque frame: no LiSecBridge", "undefined", opaque.getString("sec"))
            assertEquals("opaque frame: no LiNative", "undefined", opaque.getString("native"))
            assertEquals("opaque frame: no Capacitor", "undefined", opaque.getString("cap"))
            assertTrue("opaque frame cannot read parent.LiNative: " + opaque.getString("pn"), opaque.getString("pn").startsWith("ERR:SecurityError"))
            assertTrue("opaque frame cannot read parent.document", opaque.getString("pd").startsWith("ERR:SecurityError"))
            val same = JSONObject(unq(js(sc, "JSON.stringify(window.__atk.same)")))
            assertEquals("same-origin sub-frame got no reply from the native side", 0, same.getJSONArray("got").length())
            assertEquals("same-origin sub-frame has no LiNative of its own", "undefined", same.getString("native"))
            if (same.getString("bridge") == "object") assertTrue("the gate counted the sub-frame messages as denied", LiNativeGate.denied >= before + 3)
            // the trusted page is unaffected by the forged hello from the sub-frame (its session was not rotated)
            assertTrue("trusted page still works after the attack", js(sc, "(function(){try{LiNative.trStats();JSON.parse(LiNative.trStats());return true}catch(e){return false}})()") == "true")
            // a page of a foreign origin (navigation away) receives no channel at all
            val latch = CountDownLatch(1)
            sc.onActivity { a -> a.bridge.webView.loadDataWithBaseURL("https://evil.example/", "<html><script>document.title=[typeof LiNativeBridge,typeof androidBridge,typeof LiSecBridge,typeof LiNative].join()</script></html>", "text/html", "utf-8", null); latch.countDown() }
            latch.await(5, TimeUnit.SECONDS)
            assertEquals("\"undefined,undefined,undefined,undefined\"", waitFor(sc, "(document.title&&document.title.indexOf('undefined')===0)?document.title:false", 20))
        }
    }

    // Any API level (also the API 24 image, whose WebView cannot run the app page): the gate refuses a WebView that has no WebMessageListener support, and says so.
    @Test fun gateRefusesAWebViewThatCannotDoWebMessageListeners() {
        ActivityScenario.launch(MainActivity::class.java).use { sc ->
            val got = arrayOfNulls<Boolean>(1); val latch = CountDownLatch(1)
            sc.onActivity { a -> LiNativeGate.featureCheck = { false }; val w = WebView(a); got[0] = LiNativeGate.install(w, ORIGIN, Rec()); w.destroy(); latch.countDown() }
            assertTrue(latch.await(30, TimeUnit.SECONDS))
            assertEquals("install refuses on a WebView without WebMessageListener support (API ${Build.VERSION.SDK_INT})", false, got[0])
        }
    }

    @Test fun aWebViewWithoutWebMessageListenerGetsNoChannelAtAll() {
        assumeTrue(Build.VERSION.SDK_INT >= 30)
        ActivityScenario.launch(MainActivity::class.java).use { sc ->
            // The probe WebView shares the WebView renderer with the app's own page. Wait (on the real condition) until the app page has finished starting before measuring anything else:
            // loading a second page while the first is still running its start-up work is slow on a CI emulator and says nothing about the gate.
            assertTrue("app page ready before the probe", waitFor(sc, "(window.LiNative&&window.LiCore&&LiCore.available())?true:false", 180) == "true")
            fun probe(supported: Boolean): String {
                LiNativeGate.featureCheck = { supported }
                val res = arrayOfNulls<Boolean>(1); val title = arrayOfNulls<String>(1); val done = CountDownLatch(1); val ev = CopyOnWriteArrayList<String>(); val t0 = System.nanoTime()
                fun at(m: String) { ev.add("${(System.nanoTime() - t0) / 1_000_000}ms $m") }
                var web: WebView? = null
                sc.onActivity { a ->
                    val w = WebView(a); web = w; w.settings.javaScriptEnabled = true
                    a.addContentView(w, android.view.ViewGroup.LayoutParams(8, 8))   // attached and visible, as a real WebView is
                    res[0] = LiNativeGate.install(w, ORIGIN, Rec())
                    w.webViewClient = object : android.webkit.WebViewClient() {
                        override fun onPageStarted(v: WebView, u: String, f: android.graphics.Bitmap?) { at("started") }
                        override fun onReceivedError(v: WebView, r: android.webkit.WebResourceRequest, e: android.webkit.WebResourceError) { at("error ${e.errorCode} ${e.description} ${r.url}") }
                        override fun onRenderProcessGone(v: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean { at("render process gone crash=${d.didCrash()}"); done.countDown(); return true }
                        override fun onPageFinished(v: WebView, u: String) { at("finished"); v.evaluateJavascript("typeof LiNativeBridge+','+typeof LiNative+','+typeof androidBridge") { r -> title[0] = r; done.countDown() } }
                    }
                    w.loadDataWithBaseURL("$ORIGIN/", "<html><body>x</body></html>", "text/html", "utf-8", null)
                }
                // wait for the real event (not a fixed pause); the bound only exists so a hang is reported with evidence instead of blocking forever
                val finished = done.await(120, TimeUnit.SECONDS)
                val prog = arrayOf(-1); val pkg = arrayOfNulls<String>(1)
                sc.onActivity { a -> prog[0] = web?.progress ?: -1; val p = androidx.webkit.WebViewCompat.getCurrentWebViewPackage(a); pkg[0] = "${p?.packageName} ${p?.versionName}" }
                assertTrue("probe page did not finish loading in 120 s (supported=$supported, progress=${prog[0]}, webview=${pkg[0]}, events=$ev)", finished && title[0] != null)
                sc.onActivity { a -> web?.let { (it.parent as? android.view.ViewGroup)?.removeView(it); it.destroy() } }
                return "${res[0]}:${title[0]}"
            }
            assertEquals("outdated WebView: install refuses, nothing is injected, no fallback object", "false:\"undefined,undefined,undefined\"", probe(false))
            assertEquals("capable WebView: channel exists for the app origin only", "true:\"object,undefined,undefined\"", probe(true))
        }
    }
}
