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
                var sizes = [1, 4, 16, 32];
                var jsHeap = function(){ try { return performance.memory.usedJSHeapSize; } catch(e) { return -1; } };
                (async function(){
                  for (var i = 0; i < sizes.length; i++) {
                    var chars = sizes[i] * 1024 * 1024 / 2, t = para.repeat(Math.ceil(chars / para.length)).slice(0, chars), h0 = jsHeap(), t0 = performance.now(), row = { mb: sizes[i], chars: t.length };
                    try {
                      var o = await window.LiCore.doc({ op: 'txt_render', text: t }); row.ok = o.html && o.html.length > t.length / 2; row.outChars = o.html ? o.html.length : 0;
                    } catch (e) { row.ok = false; row.err = String(e && e.message || e).slice(0, 160); }
                    row.ms = Math.round(performance.now() - t0); row.jsHeapDeltaMB = h0 < 0 ? -1 : Math.round((jsHeap() - h0) / 1048576);
                    res.push(row); window.__liPart = JSON.stringify(res); if (!row.ok) break;
                  }
                  window.__liXfer = JSON.stringify(res);
                })();
                return 'started';
              })()
            """.trimIndent()
            js(scenario, script)
            val rows = waitFor(scenario, "window.__liXfer", 420)
            if (rows == "timeout") Log.i("LiWaraqa", "capacitor-transfer TIMEOUT partial=" + js(scenario, "window.__liPart"))
            assertTrue("transfer run finished", rows != "timeout")
            val arr = org.json.JSONArray(JSONObject("{\"v\":$rows}").getString("v"))
            val rt = Runtime.getRuntime()
            Log.i("LiWaraqa", "capacitor-transfer rows=${arr} nativeHeapMB=${Debug.getNativeHeapAllocatedSize() / 1048576} javaHeapMB=${(rt.totalMemory() - rt.freeMemory()) / 1048576} maxJavaHeapMB=${rt.maxMemory() / 1048576}")
            for (i in 0 until arr.length()) Log.i("LiWaraqa", "capacitor-transfer " + arr.getJSONObject(i))
            // asserted floor: 1 MB and 4 MB chapters (typical large chapters) must cross the bridge; bigger sizes are limits to report
            assertTrue("1 MB crosses the bridge", arr.length() >= 1 && arr.getJSONObject(0).optBoolean("ok"))
            assertTrue("4 MB crosses the bridge", arr.length() >= 2 && arr.getJSONObject(1).optBoolean("ok"))
        }
    }
}
