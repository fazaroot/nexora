package com.fazax.nexora

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.wifi.ScanResult
import android.net.wifi.WifiManager
import android.os.Build
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max

object WifiAnalyzer {
    @JvmStatic
    fun analyze(context: Context): String {
        val permissionGranted = hasLocationPermission(context)
        if (!permissionGranted) {
            ActivityRegistry.current()?.requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 4102)
        }
        val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            ?: return JSONObject()
                .put("status", "unavailable")
                .put("permission_granted", permissionGranted)
                .put("wifi_enabled", false)
                .put("scan_started", false)
                .put("scan_throttled", false)
                .put("message", "WifiManager Android tidak tersedia di perangkat ini.")
                .put("current", JSONObject.NULL)
                .put("networks", JSONArray())
                .put("channel_scores", JSONArray())
                .put("recommendations", JSONArray())
                .toString()

        val wifiEnabled = wifiManager.isWifiEnabled
        var scanStarted = false
        var scanThrottled = false
        var scanMessage = ""
        if (wifiEnabled && permissionGranted) {
            val latch = CountDownLatch(1)
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(receiverContext: Context?, intent: Intent?) {
                    latch.countDown()
                }
            }
            var registered = false
            try {
                val filter = IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
                } else {
                    @Suppress("UnspecifiedRegisterReceiverFlag")
                    context.registerReceiver(receiver, filter)
                }
                registered = true
                @Suppress("DEPRECATION")
                scanStarted = wifiManager.startScan()
                if (scanStarted) {
                    latch.await(4, TimeUnit.SECONDS)
                } else {
                    scanThrottled = true
                    scanMessage = "Android membatasi scan WiFi baru; hasil terakhir yang tersedia ditampilkan."
                }
            } catch (error: SecurityException) {
                scanThrottled = true
                scanMessage = "Scan WiFi ditolak Android: ${error.message ?: "izin/lokasi belum siap"}"
            } catch (error: Exception) {
                scanMessage = "Scan WiFi gagal dimulai: ${error.message ?: "error tidak diketahui"}"
            } finally {
                if (registered) {
                    try { context.unregisterReceiver(receiver) } catch (_: Exception) {}
                }
            }
        }

        val scanResults = try {
            @Suppress("DEPRECATION")
            wifiManager.scanResults ?: emptyList()
        } catch (_: Exception) {
            emptyList()
        }.sortedByDescending { it.level }

        val networks = JSONArray()
        scanResults.forEach { networks.put(networkJson(it)) }
        val scores = channelScores(scanResults)
        val recommendations = JSONArray()
        recommendations.put(recommendationText("2.4 GHz", scores.filter { it.optString("band") == "2.4 GHz" }))
        recommendations.put(recommendationText("5 GHz", scores.filter { it.optString("band") == "5 GHz" }))

        val status = when {
            !permissionGranted -> "permission_requested"
            !wifiEnabled -> "wifi_off"
            else -> "ok"
        }
        val message = when {
            !permissionGranted -> "Izin lokasi dibutuhkan Android untuk membaca SSID dan hasil scan WiFi. Setujui izin lalu scan lagi."
            !wifiEnabled -> "WiFi mati. Nyalakan WiFi lalu scan lagi."
            scanMessage.isNotEmpty() -> scanMessage
            scanResults.isEmpty() -> "Belum ada jaringan WiFi terbaca. Android bisa membatasi scan bila lokasi perangkat mati atau scan terlalu sering."
            else -> "Scan WiFi selesai. Android membatasi frekuensi scan, jadi hasil bisa berasal dari scan terakhir bila scan baru ditahan."
        }

        return JSONObject()
            .put("status", status)
            .put("permission_granted", permissionGranted)
            .put("wifi_enabled", wifiEnabled)
            .put("scan_started", scanStarted)
            .put("scan_throttled", scanThrottled)
            .put("message", message)
            .put("current", currentJson(context, wifiManager))
            .put("networks", networks)
            .put("channel_scores", JSONArray(scores))
            .put("recommendations", recommendations)
            .toString()
    }

    private fun hasLocationPermission(context: Context): Boolean {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    }

    private fun currentJson(context: Context, wifiManager: WifiManager): JSONObject {
        @Suppress("DEPRECATION")
        val info = wifiManager.connectionInfo
        val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val linkProperties = connectivity?.activeNetwork?.let { connectivity.getLinkProperties(it) }
        val ipv4Address = linkProperties?.linkAddresses?.firstOrNull { it.address.hostAddress?.contains('.') == true }
        val dhcp = try { wifiManager.dhcpInfo } catch (_: Exception) { null }
        val frequency = info?.frequency ?: 0
        val rssi = info?.rssi ?: -127
        val ssid = cleanSsid(info?.ssid)
        val bssid = info?.bssid?.takeUnless { it == "02:00:00:00:00:00" }
        val dns = JSONArray()
        linkProperties?.dnsServers?.forEach { server -> server.hostAddress?.let { dns.put(it) } }
        if (dns.length() == 0 && dhcp != null) {
            if (dhcp.dns1 != 0) dns.put(intToIp(dhcp.dns1))
            if (dhcp.dns2 != 0) dns.put(intToIp(dhcp.dns2))
        }
        val gateway = linkProperties?.routes?.firstOrNull { it.isDefaultRoute }?.gateway?.hostAddress ?: dhcp?.gateway?.takeIf { it != 0 }?.let { intToIp(it) }
        val prefixLength = ipv4Address?.prefixLength
        return JSONObject()
            .put("connected", ssid != null || (info?.networkId ?: -1) != -1)
            .putNullable("ssid", ssid)
            .putNullable("bssid", bssid)
            .putNullable("rssi", if (rssi == -127) null else rssi)
            .putNullable("signal_percent", if (rssi == -127) null else signalPercent(rssi))
            .putNullable("link_speed_mbps", info?.linkSpeed?.takeIf { it > 0 })
            .putNullable("rx_link_speed_mbps", if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) info?.rxLinkSpeedMbps?.takeIf { it > 0 } else null)
            .putNullable("tx_link_speed_mbps", if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) info?.txLinkSpeedMbps?.takeIf { it > 0 } else null)
            .putNullable("frequency_mhz", frequency.takeIf { it > 0 })
            .putNullable("channel", channelForFrequency(frequency))
            .putNullable("band", bandForFrequency(frequency))
            .putNullable("ip_address", ipv4Address?.address?.hostAddress ?: info?.ipAddress?.takeIf { it != 0 }?.let { intToIp(it) })
            .putNullable("gateway", gateway)
            .put("dns_servers", dns)
            .putNullable("netmask", prefixLength?.let { prefixToNetmask(it) } ?: dhcp?.netmask?.takeIf { it != 0 }?.let { intToIp(it) })
            .putNullable("prefix_length", prefixLength)
    }

    private fun networkJson(result: ScanResult): JSONObject {
        val channel = channelForFrequency(result.frequency)
        val ageMs = max(0L, SystemClock.elapsedRealtime() - (result.timestamp / 1000L))
        return JSONObject()
            .put("ssid", result.SSID ?: "")
            .put("bssid", result.BSSID ?: "")
            .put("rssi", result.level)
            .put("signal_percent", signalPercent(result.level))
            .put("frequency_mhz", result.frequency)
            .putNullable("channel", channel)
            .putNullable("band", bandForFrequency(result.frequency))
            .put("channel_width", channelWidthLabel(result.channelWidth))
            .put("center_freq0", result.centerFreq0)
            .put("capabilities", result.capabilities ?: "")
            .put("security", securityLabel(result.capabilities ?: ""))
            .put("age_seconds", ageMs / 1000L)
    }

    private fun channelScores(results: List<ScanResult>): List<JSONObject> {
        val scores = mutableListOf<JSONObject>()
        listOf(1, 6, 11).forEach { candidate ->
            scores.add(scoreJson("2.4 GHz", candidate, results.filter { bandForFrequency(it.frequency) == "2.4 GHz" }))
        }
        val fiveCandidates = listOf(36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144, 149, 153, 157, 161, 165)
        val fiveScores = fiveCandidates.map { candidate -> scoreJson("5 GHz", candidate, results.filter { bandForFrequency(it.frequency) == "5 GHz" }) }
            .sortedWith(compareBy<JSONObject> { it.optDouble("score", 0.0) }.thenBy { it.optInt("channel", 0) })
            .take(6)
        scores.addAll(fiveScores)
        return scores
    }

    private fun scoreJson(band: String, candidate: Int, results: List<ScanResult>): JSONObject {
        var score = 0.0
        var count = 0
        var strongest: Int? = null
        results.forEach { result ->
            val channel = channelForFrequency(result.frequency) ?: return@forEach
            val distance = abs(channel - candidate)
            val overlap = when {
                band == "2.4 GHz" && distance <= 4 -> (5 - distance).toDouble()
                band != "2.4 GHz" && distance == 0 -> 1.0
                else -> 0.0
            }
            if (overlap > 0.0) {
                count += 1
                strongest = max(strongest ?: result.level, result.level)
                score += overlap * ((result.level + 100).coerceIn(0, 70) / 10.0)
            }
        }
        return JSONObject()
            .put("band", band)
            .put("channel", candidate)
            .put("score", score)
            .put("network_count", count)
            .putNullable("strongest_rssi", strongest)
    }

    private fun recommendationText(band: String, scores: List<JSONObject>): String {
        if (scores.isEmpty()) return "$band: belum ada data channel."
        val best = scores.minWithOrNull(compareBy<JSONObject> { it.optDouble("score", 0.0) }.thenBy { it.optInt("channel", 0) }) ?: return "$band: belum ada data channel."
        return "$band paling longgar: channel ${best.optInt("channel")} (skor gangguan ${"%.1f".format(best.optDouble("score", 0.0))}, ${best.optInt("network_count")} jaringan berdekatan)."
    }

    private fun cleanSsid(value: String?): String? {
        val cleaned = value?.trim()?.trim('"')?.takeIf { it.isNotEmpty() && it != "<unknown ssid>" }
        return cleaned
    }

    private fun signalPercent(rssi: Int): Int = ((rssi + 100) * 2).coerceIn(0, 100)

    private fun bandForFrequency(frequency: Int): String? = when (frequency) {
        in 2400..2500 -> "2.4 GHz"
        in 4900..5900 -> "5 GHz"
        in 5925..7125 -> "6 GHz"
        else -> null
    }

    private fun channelForFrequency(frequency: Int): Int? = when {
        frequency == 2484 -> 14
        frequency in 2412..2472 -> (frequency - 2407) / 5
        frequency in 5000..5900 -> (frequency - 5000) / 5
        frequency in 5955..7115 -> (frequency - 5950) / 5
        else -> null
    }

    private fun channelWidthLabel(width: Int): String = when (width) {
        ScanResult.CHANNEL_WIDTH_20MHZ -> "20 MHz"
        ScanResult.CHANNEL_WIDTH_40MHZ -> "40 MHz"
        ScanResult.CHANNEL_WIDTH_80MHZ -> "80 MHz"
        ScanResult.CHANNEL_WIDTH_160MHZ -> "160 MHz"
        ScanResult.CHANNEL_WIDTH_80MHZ_PLUS_MHZ -> "80+80 MHz"
        else -> "Tidak diketahui"
    }

    private fun securityLabel(capabilities: String): String {
        val caps = capabilities.uppercase()
        return when {
            caps.contains("SAE") || caps.contains("WPA3") -> "WPA3"
            caps.contains("WPA2") -> "WPA2"
            caps.contains("WPA") -> "WPA"
            caps.contains("WEP") -> "WEP"
            caps.contains("EAP") -> "Enterprise/EAP"
            else -> "Open"
        }
    }

    private fun intToIp(value: Int): String = "${value and 0xff}.${value shr 8 and 0xff}.${value shr 16 and 0xff}.${value shr 24 and 0xff}"

    private fun prefixToNetmask(prefix: Int): String? {
        if (prefix !in 0..32) return null
        val mask = if (prefix == 0) 0 else (-1 shl (32 - prefix))
        return "${mask ushr 24 and 0xff}.${mask ushr 16 and 0xff}.${mask ushr 8 and 0xff}.${mask and 0xff}"
    }

    private fun JSONObject.putNullable(name: String, value: Any?): JSONObject {
        return if (value == null) put(name, JSONObject.NULL) else put(name, value)
    }
}
