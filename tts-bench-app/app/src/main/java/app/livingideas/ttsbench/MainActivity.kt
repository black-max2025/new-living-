package app.livingideas.ttsbench

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.PowerManager
import android.provider.MediaStore
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class MainActivity : Activity() {
    companion object {
        const val SHERPA_VERSION = "2.0.3"
        const val MODEL_URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2"
        const val MODEL_SHA = "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427"
        const val MODEL_ARCHIVE_MB = 128.8
        const val MODEL_EXTRACTED_MB = 138.6
    }

    private lateinit var logView: TextView
    private lateinit var scroll: ScrollView
    private lateinit var status: TextView
    private val buttons = ArrayList<Button>()
    private val logLines = ArrayList<String>()
    @Volatile private var busy = false
    private var bench: Bench? = null
    private var wl: PowerManager.WakeLock? = null
    private lateinit var root: File
    private lateinit var outDir: File
    private val modelRoot get() = File(root, "model")

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        root = getExternalFilesDir(null) ?: filesDir
        outDir = File(root, "report").also { it.mkdirs() }
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(24, 24, 24, 24) }
        col.addView(TextView(this).apply { text = "TTS Bench — Supertonic 3 INT8 / Sherpa-ONNX $SHERPA_VERSION"; textSize = 16f; setTypeface(null, Typeface.BOLD) })
        col.addView(TextView(this).apply { text = "Technical test only. Independent of Living Ideas."; textSize = 12f })
        status = TextView(this).apply { textSize = 12f; setPadding(0, 12, 0, 12) }
        col.addView(status)
        fun btn(t: String, f: () -> Unit) = Button(this).apply { text = t; isAllCaps = false; setOnClickListener { f() } }.also { buttons.add(it); col.addView(it) }
        btn("1. Device info (ABI, CPU, memory)") { run("device info") { deviceInfo() } }
        btn("2. Download model (${MODEL_ARCHIVE_MB} MB) — asks first") { confirmDownload() }
        btn("3. Quick test (2 threads, short+medium)") { run("quick") { benchRun(listOf(2), listOf("short", "medium", "voweled", "mixed")) } }
        btn("4. Full test (1, 2, 4 threads, all samples)") { run("full") { benchRun(listOf(1, 2, 4), listOf("short", "medium", "long", "voweled", "mixed")) } }
        btn("5. Continuous reading, 2 minutes (2 threads)") { run("continuous 2") { contRun(2, 2) } }
        btn("6. Continuous reading, 20 minutes (2 threads)") { run("continuous 20") { contRun(2, 20) } }
        btn("7. Continuous reading, 20 minutes (1 thread)") { run("continuous 20 t1") { contRun(1, 20) } }
        btn("8. Continuous reading, 20 minutes (4 threads)") { run("continuous 20 t4") { contRun(4, 20) } }
        btn("Stop current test") { bench?.cancel = true }
        btn("Export results (zip to Downloads)") { run("export") { export() } }
        logView = TextView(this).apply { typeface = Typeface.MONOSPACE; textSize = 10f; setTextIsSelectable(true) }
        col.addView(logView)
        scroll = ScrollView(this).apply { addView(col) }
        setContentView(scroll)
        refreshStatus()
    }

    private fun log(s: String) {
        synchronized(logLines) { logLines.add(s) }
        runOnUiThread {
            val t = synchronized(logLines) { logLines.takeLast(120).joinToString("\n") }
            logView.text = t
            scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
        }
        try { File(outDir, "log.txt").appendText(s + "\n") } catch (e: Exception) { }
    }

    private fun refreshStatus() = runOnUiThread {
        val d = modelDir()
        status.text = if (d != null) "Model ready: ${d.name} (${d.listFiles()?.sumOf { it.length() }?.div(1048576)} MB on disk)" else "Model NOT downloaded. Needs ${MODEL_ARCHIVE_MB} MB download (${MODEL_EXTRACTED_MB} MB on disk). Wi-Fi recommended."
    }

    private fun modelDir(): File? = modelRoot.walkTopDown().firstOrNull { it.isFile && it.name == "tts.json" }?.parentFile

    private fun run(name: String, f: () -> Unit) {
        if (busy) { log("Busy; stop the current test first."); return }
        busy = true
        Thread {
            wl = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ttsbench:run").apply { acquire(60 * 60 * 1000L) }
            try { log("=== $name ==="); f() } catch (e: Throwable) { log("ERROR in $name: $e"); e.stackTrace.take(6).forEach { log("  $it") } }
            finally { try { wl?.release() } catch (e: Exception) { }; busy = false; refreshStatus() }
        }.start()
    }

    private fun needModel(): String? { val d = modelDir(); if (d == null) log("Download the model first (button 2)."); return d?.absolutePath }

    private fun deviceInfo() {
        val i = JSONObject()
            .put("model", "${Build.MANUFACTURER} ${Build.MODEL} (${Build.DEVICE})").put("android", "${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
            .put("supported_abis", JSONArray(Build.SUPPORTED_ABIS.toList())).put("process_is_64bit", android.os.Process.is64Bit())
            .put("app_primary_abi", Sys.primaryAbi(this)).put("native_lib_dir", applicationInfo.nativeLibraryDir)
            .put("native_libs", JSONArray(File(applicationInfo.nativeLibraryDir).list()?.toList() ?: emptyList<String>()))
            .put("cpu", Sys.cpuInfo()).put("ram_total_mb", Sys.memTotalMb()).put("sherpa_onnx_version", SHERPA_VERSION)
            .put("sherpa_library", "official v$SHERPA_VERSION Android release (libsherpa-onnx-jni.so + libonnxruntime.so)")
            .put("model_archive", "sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2").put("model_archive_sha256_expected", MODEL_SHA)
            .put("settings", "sid=6, num_steps=8, speed=1.0, maxNumSentences=1, lang via extra[lang]")
        val bt = Sys.battery(this); i.put("battery_temp_c", bt.tempC).put("battery_pct", bt.level).put("charging", bt.charging)
        File(outDir, "device.json").writeText(i.toString(2))
        i.keys().forEach { log("$it: ${i.get(it)}") }
        val fp = File(modelDir() ?: return, "fingerprint.txt")
        if (fp.exists()) log("model fingerprint:\n" + fp.readText())
    }

    private fun confirmDownload() {
        if (modelDir() != null) { log("Model already present."); return }
        val free = root.usableSpace / 1048576
        AlertDialog.Builder(this).setTitle("Download the voice model?")
            .setMessage("Size: ${MODEL_ARCHIVE_MB} MB download, ${MODEL_EXTRACTED_MB} MB on disk after extraction (free space: $free MB).\nSource: github.com/k2-fsa/sherpa-onnx (Supertonic 3 INT8).\nAfter this the app works fully offline.")
            .setPositiveButton("Download") { _, _ -> run("download") { download() } }
            .setNegativeButton("Cancel", null).show()
    }

    private fun download() {
        modelRoot.mkdirs()
        val part = File(root, "model.tar.bz2.part")
        var have = if (part.exists()) part.length() else 0L
        val c = URL(MODEL_URL).openConnection() as HttpURLConnection
        c.connectTimeout = 20000; c.readTimeout = 30000; c.instanceFollowRedirects = true
        if (have > 0) c.setRequestProperty("Range", "bytes=$have-")
        c.connect()
        if (c.responseCode == 200) have = 0
        else if (c.responseCode != 206) throw RuntimeException("HTTP ${c.responseCode}")
        val total = have + c.contentLengthLong
        log("downloading %.1f MB (resume from %.1f MB)".format(total / 1048576.0, have / 1048576.0))
        var last = 0L; val t0 = System.nanoTime()
        c.inputStream.use { inp -> FileOutputStream(part, have > 0).use { o ->
            val buf = ByteArray(64 * 1024); var got = have
            while (true) {
                val n = inp.read(buf); if (n < 0) break
                o.write(buf, 0, n); got += n
                if (got - last > 8L * 1048576) { last = got; log("  %.1f / %.1f MB (%.0f%%)".format(got / 1048576.0, total / 1048576.0, got * 100.0 / total)) }
            }
        } }
        log("download finished in %.0fs; verifying SHA-256".format((System.nanoTime() - t0) / 1e9))
        val sha = sha256(part)
        if (!sha.equals(MODEL_SHA, true)) { part.delete(); throw RuntimeException("SHA-256 mismatch: $sha (file deleted; try again)") }
        log("SHA-256 OK")
        log("extracting…")
        modelRoot.deleteRecursively(); modelRoot.mkdirs()
        TarArchiveInputStream(BZip2CompressorInputStream(BufferedInputStream(FileInputStream(part), 1 shl 16))).use { tar ->
            while (true) {
                val e = tar.nextTarEntry ?: break
                val f = File(modelRoot, e.name)
                if (!f.canonicalPath.startsWith(modelRoot.canonicalPath + File.separator)) continue
                if (e.isDirectory) { f.mkdirs(); continue }
                f.parentFile?.mkdirs()
                FileOutputStream(f).use { o -> tar.copyTo(o, 1 shl 16) }
            }
        }
        part.delete()
        val d = modelDir() ?: throw RuntimeException("tts.json not found after extraction")
        val sb = StringBuilder("archive_sha256=$sha\narchive=sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2\n")
        d.listFiles()!!.sortedBy { it.name }.forEach { sb.append("%s  %d bytes  sha256=%s\n".format(it.name, it.length(), sha256(it))) }
        File(d, "fingerprint.txt").writeText(sb.toString())
        log(sb.toString())
    }

    private fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        FileInputStream(f).use { i -> val b = ByteArray(1 shl 16); while (true) { val n = i.read(b); if (n < 0) break; md.update(b, 0, n) } }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun benchRun(threads: List<Int>, kinds: List<String>) {
        val d = needModel() ?: return
        val b = Bench(this, d, outDir, ::log).also { bench = it }
        try { b.matrix(threads, kinds, 2) } finally { writeReport(b); b.close() }
    }

    private fun contRun(thr: Int, min: Int) {
        val d = needModel() ?: return
        val b = Bench(this, d, outDir, ::log).also { bench = it }
        try { b.continuous(thr, min) } finally { writeReport(b); b.close() }
    }

    private fun writeReport(b: Bench) {
        val name = "report_${System.currentTimeMillis() / 1000}"
        val j = JSONObject().put("samples", JSONArray(b.samples.map { it.json() })).put("events", b.extraJson)
        File(outDir, "$name.json").writeText(j.toString(2))
        File(outDir, "$name.txt").writeText(b.samples.joinToString("\n") { it.line() } + "\n\n" + b.extraJson.toString(2))
        log("report saved: $name")
    }

    private fun export() {
        val zipName = "tts-bench-results-${System.currentTimeMillis() / 1000}.zip"
        val tmp = File(root, zipName)
        ZipOutputStream(FileOutputStream(tmp)).use { z ->
            outDir.walkTopDown().filter { it.isFile }.forEach { f ->
                z.putNextEntry(ZipEntry(f.relativeTo(outDir).path)); FileInputStream(f).use { it.copyTo(z) }; z.closeEntry()
            }
            modelDir()?.let { d -> File(d, "fingerprint.txt").takeIf { it.exists() }?.let { z.putNextEntry(ZipEntry("fingerprint.txt")); z.write(it.readBytes()); z.closeEntry() } }
        }
        if (Build.VERSION.SDK_INT >= 29) {
            val v = ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, zipName); put(MediaStore.Downloads.MIME_TYPE, "application/zip") }
            val u = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v)
            contentResolver.openOutputStream(u!!)!!.use { o -> FileInputStream(tmp).use { it.copyTo(o) } }
            log("exported to Downloads/$zipName")
        } else {
            if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread { requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 1) }
                log("Storage permission requested; allow it, then press Export again. Zip kept at ${tmp.absolutePath}")
                return
            }
            val dst = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), zipName)
            tmp.copyTo(dst, true); log("exported to ${dst.absolutePath}")
        }
        tmp.delete()
    }
}
