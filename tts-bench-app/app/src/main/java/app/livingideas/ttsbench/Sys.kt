package app.livingideas.ttsbench

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.system.Os
import android.system.OsConstants
import java.io.File
import java.io.RandomAccessFile

/** Process / device measurements read from /proc, /sys and public Android APIs. */
object Sys {
    private fun statusKb(key: String): Long = try {
        File("/proc/self/status").readLines().firstOrNull { it.startsWith("$key:") }
            ?.replace(Regex("[^0-9]"), "")?.toLongOrNull() ?: -1
    } catch (e: Exception) { -1 }

    fun rssMb(): Double = statusKb("VmRSS") / 1024.0
    fun hwmMb(): Double = statusKb("VmHWM") / 1024.0
    fun resetHwm() { try { File("/proc/self/clear_refs").writeText("5") } catch (e: Exception) { } }

    private val tick: Double = try { Os.sysconf(OsConstants._SC_CLK_TCK).toDouble() } catch (e: Exception) { 100.0 }
    /** Process CPU seconds (user + system), all threads. */
    fun cpuSeconds(): Double = try {
        val f = File("/proc/self/stat").readText().substringAfterLast(")").trim().split(" ")
        (f[11].toLong() + f[12].toLong()) / tick
    } catch (e: Exception) { -1.0 }

    class Batt(val tempC: Double, val level: Int, val charging: Boolean, val chargeUah: Long)
    fun battery(c: Context): Batt {
        val i: Intent? = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val t = (i?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, -1) ?: -1) / 10.0
        val lv = i?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val pl = (i?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
        val cc = try { (c.getSystemService(Context.BATTERY_SERVICE) as BatteryManager).getLongProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER) } catch (e: Exception) { -1L }
        return Batt(t, lv, pl, cc)
    }

    fun thermalStatus(c: Context): Int = try {
        if (Build.VERSION.SDK_INT >= 29) (c.getSystemService(Context.POWER_SERVICE) as PowerManager).currentThermalStatus else -1
    } catch (e: Exception) { -1 }

    /** Highest readable /sys thermal zone in °C, or null when the system does not allow reading them. */
    fun zoneMaxC(): Double? {
        var best: Double? = null
        try {
            File("/sys/class/thermal").listFiles()?.filter { it.name.startsWith("thermal_zone") }?.forEach { z ->
                try {
                    val v = File(z, "temp").readText().trim().toDouble()
                    val c = if (v > 1000) v / 1000.0 else v
                    if (c in 10.0..120.0 && (best == null || c > best!!)) best = c
                } catch (e: Exception) { }
            }
        } catch (e: Exception) { }
        return best
    }

    fun cpuInfo(): String = try {
        val lines = File("/proc/cpuinfo").readLines()
        val hw = lines.firstOrNull { it.startsWith("Hardware") }?.substringAfter(":")?.trim() ?: "?"
        val feat = lines.firstOrNull { it.startsWith("Features") }?.substringAfter(":")?.trim() ?: "?"
        val max = try { File("/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq").readText().trim().toLong() / 1000 } catch (e: Exception) { -1 }
        "hardware=$hw cores=${Runtime.getRuntime().availableProcessors()} cpu0_max_mhz=$max features=$feat"
    } catch (e: Exception) { "cpuinfo unreadable" }

    fun memTotalMb(): Long = try {
        File("/proc/meminfo").readLines().first { it.startsWith("MemTotal") }.replace(Regex("[^0-9]"), "").toLong() / 1024
    } catch (e: Exception) { -1 }

    fun primaryAbi(c: Context): String = try {
        c.applicationInfo.javaClass.getField("primaryCpuAbi").get(c.applicationInfo) as? String ?: "?"
    } catch (e: Exception) { "?" }
}

/** Streams mono PCM16 to a WAV file without holding the audio in memory. */
class WavOut(private val f: File, private val sr: Int) {
    private val raf = RandomAccessFile(f, "rw")
    private var bytes = 0L
    init { raf.setLength(0); raf.write(ByteArray(44)) }
    fun write(s: FloatArray) {
        val b = ByteArray(s.size * 2)
        for (i in s.indices) {
            val v = (s[i].coerceIn(-1f, 1f) * 32767f).toInt()
            b[2 * i] = (v and 0xff).toByte(); b[2 * i + 1] = ((v shr 8) and 0xff).toByte()
        }
        raf.write(b); bytes += b.size
    }
    fun close() {
        val h = java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        h.put("RIFF".toByteArray()); h.putInt((36 + bytes).toInt()); h.put("WAVE".toByteArray()); h.put("fmt ".toByteArray())
        h.putInt(16); h.putShort(1); h.putShort(1); h.putInt(sr); h.putInt(sr * 2); h.putShort(2); h.putShort(16)
        h.put("data".toByteArray()); h.putInt(bytes.toInt())
        raf.seek(0); raf.write(h.array()); raf.close()
    }
}
