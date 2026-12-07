package app.livingideas.ttsbench

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import com.k2fsa.sherpa.onnx.GenerationConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.getOfflineTtsConfig
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

class Sample(
    val threads: Int, val lang: String, val kind: String, val chars: Int,
    val firstChunkS: Double, val genS: Double, val audioS: Double, val chunks: Int,
    val rssBeforeMb: Double, val rssAfterMb: Double, val peakMb: Double,
    val cpuPct: Double, val tempBefore: Double, val tempAfter: Double, val wav: String?
) {
    val rtf get() = if (audioS > 0) genS / audioS else -1.0
    fun json() = JSONObject().put("threads", threads).put("lang", lang).put("kind", kind).put("chars", chars)
        .put("first_chunk_s", r(firstChunkS)).put("gen_s", r(genS)).put("audio_s", r(audioS)).put("rtf", r(rtf))
        .put("chunks", chunks).put("rss_before_mb", r(rssBeforeMb)).put("rss_after_mb", r(rssAfterMb))
        .put("peak_rss_mb", r(peakMb)).put("cpu_pct_of_one_core", r(cpuPct))
        .put("batt_temp_before_c", tempBefore).put("batt_temp_after_c", tempAfter).put("wav", wav ?: JSONObject.NULL)
    fun line() = "%d thr | %s %-7s | %4d ch | first %.2fs | gen %.1fs | audio %.1fs | RTF %.2f | peak %.0fMB | cpu %.0f%% | %.1f→%.1f°C".format(
        threads, lang, kind, chars, firstChunkS, genS, audioS, rtf, peakMb, cpuPct, tempBefore, tempAfter)
    companion object { fun r(d: Double) = Math.round(d * 1000.0) / 1000.0 }
}

class Bench(private val ctx: Context, private val modelDir: String, private val out: File, private val log: (String) -> Unit) {
    var tts: OfflineTts? = null
    var threads = 0
    var loadS = -1.0
    var loadedBefore = false
    val samples = ArrayList<Sample>()
    val extraJson = JSONArray()
    @Volatile var cancel = false
    private val wavDir = File(out, "wav").also { it.mkdirs() }

    fun load(n: Int) {
        if (tts != null && threads == n) return
        tts?.release(); tts = null
        System.gc()
        val cfg = getOfflineTtsConfig(
            modelDir = modelDir, numThreads = n, isSupertonic = true,
            durationPredictor = "duration_predictor.int8.onnx", textEncoder = "text_encoder.int8.onnx",
            vectorEstimator = "vector_estimator.int8.onnx", supertonicVocoder = "vocoder.int8.onnx",
            ttsJson = "tts.json", unicodeIndexer = "unicode_indexer.bin", voiceStyle = "voice.bin")
        val t0 = System.nanoTime()
        tts = OfflineTts(assetManager = null, config = cfg)
        loadS = (System.nanoTime() - t0) / 1e9
        threads = n
        log("load threads=$n: %.2fs%s, RSS %.0f MB".format(loadS, if (!loadedBefore) " (first load in this process)" else " (later load; files already in page cache)", Sys.rssMb()))
        extraJson.put(JSONObject().put("event", "load").put("threads", n).put("seconds", Sample.r(loadS)).put("first_in_process", !loadedBefore).put("rss_mb", Sample.r(Sys.rssMb())))
        loadedBefore = true
    }

    private fun gcfg(lang: String) = GenerationConfig(sid = 6, numSteps = 8, speed = 1.0f, extra = mapOf("lang" to lang))

    fun runSample(lang: String, kind: String, text: String, saveWav: Boolean): Sample {
        val t = tts!!
        val sr = t.sampleRate()
        val name = "${lang}_${kind}_t$threads"
        val wav = if (saveWav) WavOut(File(wavDir, "$name.wav"), sr) else null
        if (saveWav) File(wavDir, "$name.txt").writeText(text)
        Sys.resetHwm()
        val rss0 = Sys.rssMb(); val b0 = Sys.battery(ctx).tempC; val c0 = Sys.cpuSeconds()
        var first = -1.0; var samplesN = 0L; var chunks = 0
        val t0 = System.nanoTime()
        t.generateWithConfigAndCallback(text, gcfg(lang)) { s ->
            if (first < 0) first = (System.nanoTime() - t0) / 1e9
            samplesN += s.size; chunks++
            wav?.write(s)
            if (cancel) 0 else 1
        }
        val gen = (System.nanoTime() - t0) / 1e9
        val cpu = Sys.cpuSeconds() - c0
        wav?.close()
        val s = Sample(threads, lang, kind, text.length, first, gen, samplesN.toDouble() / sr, chunks, rss0, Sys.rssMb(), Sys.hwmMb(),
            if (gen > 0) cpu / gen * 100.0 else -1.0, b0, Sys.battery(ctx).tempC, if (saveWav) "wav/$name.wav" else null)
        samples.add(s); log(s.line())
        return s
    }

    /** matrix = threads x languages x (short, medium, long) + voweled Arabic + mixed. */
    fun matrix(threadList: List<Int>, kinds: List<String>, saveWavAt: Int) {
        for (n in threadList) {
            if (cancel) return
            load(n)
            runSample("en", "warmup", Texts.short("en"), false).also { samples.remove(it) }
            for (l in Texts.langs) for (k in kinds) {
                if (cancel) return
                val txt = when (k) { "short" -> Texts.short(l); "medium" -> Texts.medium(l); "long" -> Texts.long(l)
                    "voweled" -> Texts.arVoweled; else -> Texts.mixed[l] ?: continue }
                if (k == "voweled" && l != "ar") continue
                runSample(l, k, txt, n == saveWavAt)
            }
        }
    }

    /** Continuous reading: producer generates sentence by sentence while the consumer plays; nothing accumulates. */
    fun continuous(thr: Int, minutes: Int) {
        load(thr)
        val t = tts!!; val sr = t.sampleRate()
        val minBuf = AudioTrack.getMinBufferSize(sr, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val track = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(sr).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setBufferSizeInBytes(maxOf(minBuf, sr * 2 * 2)).setTransferMode(AudioTrack.MODE_STREAM).build()
        val q = LinkedBlockingQueue<ShortArray>()
        val producedFrames = AtomicLong(); val writtenFrames = AtomicLong(); val genNanos = AtomicLong(); val sentences = AtomicLong()
        val running = AtomicBoolean(true); val producerDone = AtomicBoolean(false)
        val tStart = System.nanoTime(); val endAt = tStart + minutes * 60_000_000_000L
        val fsA = java.util.concurrent.atomic.AtomicLong(-1L)
        var stallMs = 0L; var stallEvents = 0; var maxStallMs = 0L; var minLead = Double.MAX_VALUE
        
        Sys.resetHwm()
        val b0 = Sys.battery(ctx); val c0 = Sys.cpuSeconds()
        log("continuous: %d min, %d threads, sr=%d, track buffer %.1fs".format(minutes, thr, sr, maxOf(minBuf, sr * 4) / 2.0 / sr))

        val producer = Thread {
            var li = 0; var si = 0
            try {
                while (running.get() && System.nanoTime() < endAt && !cancel) {
                    val lang = Texts.langs[li]; val list = Texts.sentences(lang)
                    // keep roughly 12 s of audio ahead; do not generate faster than needed (like a real reader)
                    while (running.get() && (producedFrames.get() - playedFrames(track)) > 12L * sr) Thread.sleep(100)
                    val g0 = System.nanoTime()
                    t.generateWithConfigAndCallback(list[si], gcfg(lang)) { s ->
                        val sh = ShortArray(s.size) { (s[it].coerceIn(-1f, 1f) * 32767f).toInt().toShort() }
                        producedFrames.addAndGet(sh.size.toLong()); q.put(sh); if (running.get()) 1 else 0
                    }
                    genNanos.addAndGet(System.nanoTime() - g0); sentences.incrementAndGet()
                    si++; if (si >= list.size) { si = 0; li = (li + 1) % Texts.langs.size }
                }
            } catch (e: Throwable) { log("producer error: $e") }
            producerDone.set(true)
        }
        val consumer = Thread {
            try {
                var started = false
                while (running.get()) {
                    val c = q.poll(100, TimeUnit.MILLISECONDS)
                    if (c == null) { if (producerDone.get()) break else continue }
                    track.write(c, 0, c.size)
                    writtenFrames.addAndGet(c.size.toLong())
                    if (!started) { track.play(); started = true; fsA.set(System.nanoTime() - tStart) }
                }
            } catch (e: Throwable) { log("consumer error: $e") }
        }
        producer.start(); consumer.start()

        // monitor: stalls (nothing left to play while reading is still running), lead, 30 s samples
        var nextSample = tStart + 30_000_000_000L; var stalled = false; var stallStart = 0L
        var lastAud = 0L; var lastGen = 0L; val rows = JSONArray()
        while (consumer.isAlive) {
            Thread.sleep(100)
            if (cancel) { running.set(false) }
            val head = playedFrames(track); val lead = (writtenFrames.get() - head).toDouble() / sr
            if (fsA.get() >= 0 && !producerDone.get()) {
                if (lead < minLead) minLead = lead
                val empty = lead < 0.05
                if (empty && !stalled) { stalled = true; stallStart = System.nanoTime(); stallEvents++ }
                if (!empty && stalled) { stalled = false; val d = (System.nanoTime() - stallStart) / 1_000_000; stallMs += d; if (d > maxStallMs) maxStallMs = d }
            }
            val now = System.nanoTime()
            if (now >= nextSample) {
                nextSample += 30_000_000_000L
                val b = Sys.battery(ctx); val aud = producedFrames.get(); val gen = genNanos.get()
                val winRtf = if (aud - lastAud > 0) ((gen - lastGen) / 1e9) / ((aud - lastAud).toDouble() / sr) else -1.0
                lastAud = aud; lastGen = gen
                val row = JSONObject().put("t_s", (now - tStart) / 1_000_000_000L).put("batt_c", b.tempC).put("zone_c", Sys.zoneMaxC() ?: JSONObject.NULL)
                    .put("thermal_status", Sys.thermalStatus(ctx)).put("batt_pct", b.level).put("rss_mb", Sample.r(Sys.rssMb()))
                    .put("lead_s", Sample.r(lead)).put("window_rtf", Sample.r(winRtf)).put("underruns", track.underrunCount)
                rows.put(row)
                log("t=%ds batt %.1f°C thermal=%d RSS %.0fMB lead %.1fs winRTF %.2f underruns %d stalls %d".format(
                    (now - tStart) / 1_000_000_000L, b.tempC, Sys.thermalStatus(ctx), Sys.rssMb(), lead, winRtf, track.underrunCount, stallEvents))
            }
            if (now > endAt && !producerDone.get()) running.set(running.get()) // producer stops on its own at endAt
        }
        producer.join(); consumer.join()
        val firstSoundS = if (fsA.get() < 0) -1.0 else fsA.get() / 1e9
        // let the tail finish playing
        val tail = (writtenFrames.get() - playedFrames(track)).toDouble() / sr
        if (tail > 0 && !cancel) Thread.sleep((tail * 1000).toLong() + 300)
        val under = track.underrunCount
        track.stop(); track.release()
        val wall = (System.nanoTime() - tStart) / 1e9
        val audio = producedFrames.get().toDouble() / sr; val gen = genNanos.get() / 1e9
        val b1 = Sys.battery(ctx)
        val res = JSONObject().put("event", "continuous").put("threads", thr).put("minutes_requested", minutes).put("wall_s", Sample.r(wall))
            .put("time_to_first_sound_s", Sample.r(firstSoundS)).put("audio_generated_s", Sample.r(audio)).put("generation_s", Sample.r(gen))
            .put("overall_rtf", Sample.r(if (audio > 0) gen / audio else -1.0)).put("sentences", sentences.get())
            .put("underruns_audiotrack", under).put("stall_events", stallEvents).put("stall_ms_total", stallMs).put("stall_ms_max", maxStallMs)
            .put("min_lead_s", Sample.r(if (minLead == Double.MAX_VALUE) -1.0 else minLead))
            .put("peak_rss_mb", Sample.r(Sys.hwmMb())).put("avg_cpu_pct_of_one_core", Sample.r((Sys.cpuSeconds() - c0) / wall * 100.0))
            .put("batt_temp_start_c", b0.tempC).put("batt_temp_end_c", b1.tempC).put("batt_pct_start", b0.level).put("batt_pct_end", b1.level)
            .put("charging_at_start", b0.charging).put("charging_at_end", b1.charging).put("charge_uah_start", b0.chargeUah).put("charge_uah_end", b1.chargeUah)
            .put("cancelled", cancel).put("samples_30s", rows)
        extraJson.put(res)
        log("DONE continuous: first sound %.2fs, audio %.0fs, gen %.0fs, RTF %.2f, underruns %d, stalls %d (max %d ms), min lead %.1fs, peak %.0f MB, batt %.1f→%.1f°C".format(
            firstSoundS, audio, gen, if (audio > 0) gen / audio else -1.0, under, stallEvents, maxStallMs, if (minLead == Double.MAX_VALUE) -1.0 else minLead, Sys.hwmMb(), b0.tempC, b1.tempC))
    }

    private fun playedFrames(t: AudioTrack): Long = t.playbackHeadPosition.toLong() and 0xffffffffL

    fun close() { tts?.release(); tts = null }
}
