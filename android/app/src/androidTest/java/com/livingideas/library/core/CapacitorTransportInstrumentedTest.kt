package com.livingideas.library.core

import android.os.Build
import android.os.Debug
import android.util.Log
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.livingideas.library.MainActivity
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Phase 3 gap 6: the real app path for large chapters — WebView JS (LiCore.doc) -> Capacitor bridge -> LiCorePlugin.docProcess -> JNI -> Rust -> back.
 * Only TEXT crosses (a JSON string); nothing is Base64-encoded (images stay in the web layer). The test builds the text inside the WebView,
 * so no size is ever pushed through adb or Kotlin first. Sizes above the asserted ones are measured and logged, not assumed to pass.
 * Numbers are from the CI emulator / runner, not from a physical device.
 */
@RunWith(AndroidJUnit4::class)
class CapacitorTransportInstrumentedTest {
    private fun js(scenario: ActivityScenario<MainActivity>, code: String, timeoutS: Long = 60): String {
        val latch = CountDownLatch(1); var out = ""
        scenario.onActivity { a -> a.bridge.webView.evaluateJavascript(code) { v -> out = v ?: "null"; latch.countDown() } }
        assertTrue("evaluateJavascript timed out", latch.await(timeoutS, TimeUnit.SECONDS))
        return out
    }

    private fun waitFor(scenario: ActivityScenario<MainActivity>, expr: String, timeoutS: Long): String {
        val end = System.nanoTime() + timeoutS * 1_000_000_000L
        while (System.nanoTime() < end) { val v = js(scenario, expr); if (v != "null" && v != "undefined" && v != "false") return v; Thread.sleep(250) }
        return "timeout"
    }

    @Test
    fun largeChapterThroughCapacitorBridge() {
        // Same condition as LiCoreInstrumentedTest.javascriptReachesRustAndBack: the API 24 system image ships a WebView too old to run the app's page,
        // so the Capacitor hop is measured on API 30+ only (API 34 in CI). The JNI hop is measured on both (DocumentInstrumentedTest).
        assumeTrue(Build.VERSION.SDK_INT >= 30)
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            assertTrue("page + LiCore ready", waitFor(scenario, "(window.LiCore&&LiCore.available())?true:false", 120) == "true")
            val script = """
              (function(){
                window.__liXfer = null; window.__liPart = '[]'; var res = [];
                var para = 'مرحبا بكم في الكتاب. Hello world, a sentence of mixed text.\n\n';
                var mk = function(chars){ return para.repeat(Math.ceil(chars / para.length)).slice(0, chars); };
                (async function(){
                  try {
                    for (var w = 0; w < 40 && !(window.LiCore && LiCore.available()); w++) await new Promise(function (r) { setTimeout(r, 250); }); /* the page may reload once while the app settles */
                    await window.LiCore.doc({ op: 'txt_render', text: 'warm up' });
                    var sizes = [4000, 16000, 64000, 128000, 200000];
                    for (var i = 0; i < sizes.length; i++) {
                      var t = mk(sizes[i]), row = { chars: sizes[i], ms: [] };
                      for (var k = 0; k < 3; k++) { var t0 = performance.now(); try { var o = await window.LiCore.doc({ op: 'txt_render', text: t }); row.ok = !!(o && o.html && o.html.length > t.length / 2); } catch (e) { row.ok = false; row.err = String(e && e.message || e).slice(0, 120); } row.ms.push(Math.round(performance.now() - t0)); }
                      res.push(row); window.__liPart = JSON.stringify(res);
                    }
                    var many = performance.now(); for (var n = 0; n < 50; n++) await window.LiCore.doc({ op: 'txt_render', text: mk(4000) });
                    var rej = { chars: 300000, limit: window.LiCore.limit }, r0 = performance.now();
                    try { await window.LiCore.doc({ op: 'txt_render', text: mk(300000) }); rej.refused = false; } catch (e) { rej.refused = /doc-too-large/.test(String(e && e.message)); }
                    rej.ms = Math.round(performance.now() - r0);
                    window.__liXfer = JSON.stringify({ rows: res, fifty4k: Math.round(performance.now() - many - rej.ms), rej: rej });
                  } catch (e) { window.__liXfer = JSON.stringify({ error: String(e && e.message || e) }); }
                })();
                return 'started';
              })()
            """.trimIndent()
            js(scenario, script)
            val rows = waitFor(scenario, "window.__liXfer", 420)
            if (rows == "timeout") Log.i("LiWaraqa", "capacitor-transfer TIMEOUT partial=" + js(scenario, "window.__liPart"))
            assertTrue("transfer run finished", rows != "timeout")
            val o = JSONObject(JSONObject("{\"v\":$rows}").getString("v"))
            val rt = Runtime.getRuntime()
            Log.i("LiWaraqa", "capacitor-transfer result=$o nativeHeapMB=${Debug.getNativeHeapAllocatedSize() / 1048576} javaHeapMB=${(rt.totalMemory() - rt.freeMemory()) / 1048576} maxJavaHeapMB=${rt.maxMemory() / 1048576}")
            assertTrue("no script error: $o", !o.has("error"))
            val arr = o.getJSONArray("rows")
            for (i in 0 until arr.length()) assertTrue("rows ok: ${arr.getJSONObject(i)}", arr.getJSONObject(i).optBoolean("ok"))
            // Requests up to the limit must be quick enough for reading (median of 3, emulator): the limit exists because larger ones were measured at 5-22 s
            val last = arr.getJSONObject(arr.length() - 1).getJSONArray("ms"); val ms = (0 until 3).map { last.getInt(it) }.sorted()[1]
            assertTrue("200k-char median ${ms} ms must stay under 2500 ms", ms < 2500)
            assertTrue("above the limit the bridge is not used", o.getJSONObject("rej").optBoolean("refused"))
        }
    }
}
