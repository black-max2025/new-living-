package com.livingideas.library.core

import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Phase 3: the shared Document Core through JNI on a real Android runtime (API 24 and 34 in CI). Text-only JSON, as the app sends it. */
@RunWith(AndroidJUnit4::class)
class DocumentInstrumentedTest {
    private fun call(req: JSONObject): JSONObject = JSONObject(LiCoreNative.documentProcess(req.toString()))

    @Test
    fun sanitizesHostileHtmlAndRendersMarkdown() {
        assertTrue(LiCoreNative.available)
        val r = call(JSONObject().put("op", "html_sanitize").put("html", "<p onclick=\"x()\">Hello</p><script>alert(1)</script><iframe src=\"https://e.example/\"></iframe>"))
        val html = r.getString("html")
        assertTrue(html, html.contains("Hello"))
        assertFalse(html, html.contains("script") || html.contains("iframe") || html.contains("onclick"))
        val md = call(JSONObject().put("op", "md_render").put("text", "# T\n\n| a | b |\n|---|---|\n| 1 | 2 |\n"))
        assertTrue(md.getString("html").contains("<table"))
    }

    /** Transport measurement: large chapter text through the JNI string path. Capacitor's own JSON bridge is NOT covered here. */
    @Test
    fun largeTextRoundTrips() {
        assertTrue(LiCoreNative.available)
        val para = "مرحبا بكم في الكتاب. Hello world, a sentence of mixed text.\n\n"
        for (mb in intArrayOf(1, 4, 16)) {
            val sb = StringBuilder(); while (sb.length < mb * 1024 * 1024 / 2) sb.append(para)
            val t0 = System.nanoTime()
            val r = call(JSONObject().put("op", "txt_render").put("text", sb.toString()))
            val ms = (System.nanoTime() - t0) / 1_000_000
            Log.i("LiWaraqa", "doc-large chars=${sb.length} ms=$ms out=${r.getString("html").length}")
            assertTrue(r.getString("html").length > sb.length / 2)
        }
    }
}
