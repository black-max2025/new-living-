package com.livingideas.library.core

import android.os.Build
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.livingideas.library.MainActivity
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Proves loading and calling on a real Android runtime. It says nothing about speed on a real phone. */
@RunWith(AndroidJUnit4::class)
class LiCoreInstrumentedTest {
    private fun listener(onStep: (Int) -> Unit) = object : LiCoreNative.Listener {
        override fun onStep(step: Int, total: Int) = onStep.invoke(step)
    }

    @Test
    fun rustLibraryLoadsAndAnswers() {
        assertTrue("libli_android.so did not load", LiCoreNative.available)
        assertEquals(1, JSONObject(LiCoreNative.info()).getInt("api"))
    }

    @Test
    fun onnxRuntimeLoadsFromRust() {
        assertTrue(LiCoreNative.available)
        val ort = JSONObject(LiCoreNative.ortProbe("libonnxruntime.so"))
        assertTrue(ort.getString("version"), ort.getString("version").startsWith("1.31."))
        assertTrue(ort.getBoolean("apiAvailable"))
    }

    @Test
    fun progressCancelAndCleanUp() {
        assertTrue(LiCoreNative.available)
        val seen = mutableListOf<Int>()
        assertEquals("done", LiCoreNative.selfTest("a", 3, 1, listener { seen.add(it) }))
        assertEquals(listOf(1, 2, 3), seen)
        assertEquals("cancelled", LiCoreNative.selfTest("b", 500, 1, listener { if (it == 2) LiCoreNative.cancel("b") }))
        assertEquals(0, LiCoreNative.activeJobs())
    }

    /** Page -> Capacitor -> Kotlin -> Rust -> page. Needs a current WebView, so old system images skip it. */
    @Test
    fun javascriptReachesRustAndBack() {
        assumeTrue(Build.VERSION.SDK_INT >= 30)
        val script = """
            (function(){
              if (!window.__lc && window.LiCore && LiCore.available()) {
                window.__lc = 'pending';
                (async function(){
                  try {
                    var events = [], info = await LiCore.info(), ort = await LiCore.ortProbe();
                    var done = await LiCore.selfTest({steps: 3, stepMs: 5}, function(e){ events.push(e.state); });
                    var cancelled = await LiCore.selfTest({id: 'x', steps: 500, stepMs: 5}, function(e){ if (e.step === 2 && e.state === 'running') LiCore.cancel('x'); });
                    await new Promise(function(r){ setTimeout(r, 300); });
                    window.__lc = JSON.stringify({api: info.api, ort: ort.apiAvailable, done: done, cancelled: cancelled, progressed: events.indexOf('running') >= 0, active: await LiCore.activeJobs()});
                  } catch (e) { window.__lc = JSON.stringify({error: String(e && e.message || e)}); }
                })();
              }
              return window.__lc || null;
            })()
        """.trimIndent()
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            repeat(120) {
                val latch = CountDownLatch(1)
                var raw = "null"
                scenario.onActivity { a -> a.bridge.webView.evaluateJavascript(script) { v -> raw = v; latch.countDown() } }
                latch.await(5, TimeUnit.SECONDS)
                if (raw.startsWith("\"{")) {
                    val r = JSONObject(org.json.JSONTokener(raw).nextValue() as String)
                    assertEquals(r.toString(), 1, r.optInt("api"))
                    assertTrue(r.toString(), r.getBoolean("ort") && r.getBoolean("progressed"))
                    assertEquals("done", r.getString("done"))
                    assertEquals("cancelled", r.getString("cancelled"))
                    assertEquals(0, r.getInt("active"))
                    return
                }
                Thread.sleep(500)
            }
            fail("the page never got an answer from the Rust core")
        }
    }
}
