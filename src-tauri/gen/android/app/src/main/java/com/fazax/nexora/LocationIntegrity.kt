package com.fazax.nexora

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import java.util.function.Consumer

object LocationIntegrity {
    @Suppress("DEPRECATION")
    @JvmStatic
    fun check(context: Context): String {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!fine && !coarse) {
            val activity = ActivityRegistry.current()
            if (activity != null) {
                ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 4242)
                return JSONObject().put("permission_granted", false).put("status", "permission_requested").put("message", "Izin lokasi diminta untuk verifikasi Anti Fake GPS. Setujui izin lalu tekan cek lagi.").put("mock_apps", mockApps(context)).toString()
            }
            return JSONObject().put("permission_granted", false).put("status", "permission_missing").put("message", "Izin lokasi belum diberikan dan Activity NEXORA belum siap untuk meminta izin.").put("mock_apps", mockApps(context)).toString()
        }
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
        var best: Location? = null
        var fresh = false
        for (provider in providers) {
            try {
                val current = freshLocation(context, manager, provider)
                if (current != null && (best == null || current.time > best.time)) {
                    best = current
                    fresh = true
                }
            } catch (_: SecurityException) {
            } catch (_: IllegalArgumentException) {
            }
        }
        if (best == null) {
            for (provider in providers) {
                try {
                    val location = manager.getLastKnownLocation(provider)
                    if (location != null && (best == null || location.time > best.time)) best = location
                } catch (_: SecurityException) {
                } catch (_: IllegalArgumentException) {
                }
            }
        }
        val result = JSONObject()
        result.put("permission_granted", true)
        result.put("mock_apps", mockApps(context))
        result.put("fresh", fresh)
        if (best == null) {
            result.put("status", "unavailable")
            result.put("message", "Lokasi belum tersedia. Nyalakan GPS, buka aplikasi peta sebentar, lalu cek lagi.")
            return result.toString()
        }
        val isMock = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) best.isMock else best.isFromMockProvider
        result.put("status", if (isMock) "mock_detected" else "no_mock_detected")
        result.put("is_mock", isMock)
        result.put("provider", best.provider ?: "unknown")
        result.put("latitude", best.latitude)
        result.put("longitude", best.longitude)
        result.put("accuracy_m", if (best.hasAccuracy()) best.accuracy.toDouble() else JSONObject.NULL)
        result.put("speed_mps", if (best.hasSpeed()) best.speed.toDouble() else JSONObject.NULL)
        result.put("bearing_deg", if (best.hasBearing()) best.bearing.toDouble() else JSONObject.NULL)
        result.put("altitude_m", if (best.hasAltitude()) best.altitude else JSONObject.NULL)
        result.put("time_ms", best.time)
        result.put("age_seconds", ((System.currentTimeMillis() - best.time).coerceAtLeast(0) / 1000))
        result.put("message", if (isMock) "Android menandai lokasi ini sebagai mock/fake GPS. NEXORA menolak membuka aplikasi sampai fake GPS dimatikan." else "Android tidak menandai lokasi ini sebagai mock. Ini indikator perangkat, bukan bukti mutlak.")
        return result.toString()
    }

    private fun freshLocation(context: Context, manager: LocationManager, provider: String): Location? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null
        if (!manager.isProviderEnabled(provider)) return null
        val latch = CountDownLatch(1)
        val reference = AtomicReference<Location?>(null)
        val cancellation = CancellationSignal()
        return try {
            manager.getCurrentLocation(provider, cancellation, context.mainExecutor, Consumer { location ->
                reference.set(location)
                latch.countDown()
            })
            if (latch.await(2500, TimeUnit.MILLISECONDS)) {
                reference.get()
            } else {
                cancellation.cancel()
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun mockApps(context: Context): JSONArray {
        val apps = JSONArray()
        try {
            val packages = context.packageManager.getInstalledPackages(PackageManager.GET_PERMISSIONS)
            for (info in packages) {
                val permissions = info.requestedPermissions ?: continue
                if (permissions.contains("android.permission.ACCESS_MOCK_LOCATION")) {
                    apps.put(info.packageName)
                    if (apps.length() >= 20) break
                }
            }
        } catch (_: Exception) {
        }
        return apps
    }
}
