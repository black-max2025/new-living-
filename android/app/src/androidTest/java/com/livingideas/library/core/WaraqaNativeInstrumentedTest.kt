package com.livingideas.library.core

import android.os.Build
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * Native Waraqa (official waraqa-rs through JNI, ONNX Runtime 1.31 from the app's own libraries) on the emulator.
 * The output must equal the official reference output (text, order, boxes). Numbers go to the log (tag LiWaraqa).
 */
@RunWith(AndroidJUnit4::class)
class WaraqaNativeInstrumentedTest {
    private val target = InstrumentationRegistry.getInstrumentation().targetContext
    private val tests = InstrumentationRegistry.getInstrumentation().context

    private fun modelsDir(): File {
        val dir = File(target.filesDir, "li-waraqa-test").apply { mkdirs() }
        for (name in listOf("lines.onnx", "v1.onnx")) {
            val f = File(dir, name)
            if (f.length() == 0L) target.assets.open("public/waraqa/models/$name").use { i -> f.outputStream().use { i.copyTo(it) } }
        }
        return dir
    }

    @Test
    fun readsPagesLikeTheOfficialLibrary() {
        assumeTrue(LiCoreNative.available)
        val abi = runCatching { target.applicationInfo.javaClass.getField("primaryCpuAbi").get(target.applicationInfo) }.getOrNull()
        Log.i("LiWaraqa", "sdk=${Build.VERSION.SDK_INT} supported=${Build.SUPPORTED_ABIS.joinToString()} primaryCpuAbi=$abi")
        val loaded = JSONObject(LiCoreNative.waraqaLoad(modelsDir().absolutePath, File(target.applicationInfo.nativeLibraryDir, "libonnxruntime.so").absolutePath, 2))
        Log.i("LiWaraqa", "load $loaded")
        // wqPages=<name,name>: only those pages (the translated-ARM64 run reads a single small page)
        val only = InstrumentationRegistry.getArguments().getString("wqPages")?.split(",")
        Log.i("LiWaraqa", "process arch=${System.getProperty("os.arch")}")
        for (name in listOf("classical_clean", "footnotes", "modern_clean", "table", "two_columns").filter { only == null || it in only }) {
            val png = tests.assets.open("$name.png").readBytes()
            val got = JSONObject(LiCoreNative.waraqaRead(png))
            val want = JSONObject(tests.assets.open("rust-v1-$name.json").bufferedReader().readText())
            val g = got.getJSONArray("lines"); val w = want.getJSONArray("lines")
            assertEquals("$name: line count", w.length(), g.length())
            for (i in 0 until g.length()) {
                assertEquals("$name line $i text", w.getJSONObject(i).getString("text"), g.getJSONObject(i).getString("text"))
                for (k in listOf("x0", "y0", "x1", "y1")) {
                    assertEquals("$name line $i $k", w.getJSONObject(i).getJSONObject("bounds").getDouble(k), g.getJSONObject(i).getJSONObject("bounds").getDouble(k), 0.0)
                }
            }
            Log.i("LiWaraqa", "page $name lines=${g.length()} ms=${got.getLong("ms")} peakRssMB=${got.getLong("peakRssBytes") / 1048576} abi=${Build.SUPPORTED_ABIS[0]}")
        }
        LiCoreNative.waraqaClose()
        assertTrue(!LiCoreNative.waraqaLoaded())
    }
}
