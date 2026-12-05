package com.fazax.nexora

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.util.Base64
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

object OcrEngine {
    @JvmStatic
    fun recognizeImage(context: Context, base64: String): String {
        return try {
            val bytes = Base64.decode(base64, Base64.DEFAULT)
            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                ?: return errorJson("Gambar tidak dapat didekode Android")
            val scaled = scaleBitmap(bitmap, 2600)
            val text = recognizeBitmap(scaled)
            if (scaled !== bitmap) scaled.recycle()
            bitmap.recycle()
            JSONObject().put("ok", true).put("text", text).toString()
        } catch (error: Exception) {
            errorJson(error.message ?: error.javaClass.simpleName)
        }
    }

    @JvmStatic
    fun recognizePdf(context: Context, base64: String, maxPagesText: String): String {
        var tempFile: File? = null
        var descriptor: ParcelFileDescriptor? = null
        var renderer: PdfRenderer? = null
        return try {
            val maxPages = maxPagesText.toIntOrNull()?.coerceIn(1, 50) ?: 20
            val bytes = Base64.decode(base64, Base64.DEFAULT)
            tempFile = File(context.cacheDir, "nexora_ocr_${System.currentTimeMillis()}.pdf")
            tempFile.writeBytes(bytes)
            descriptor = ParcelFileDescriptor.open(tempFile, ParcelFileDescriptor.MODE_READ_ONLY)
            renderer = PdfRenderer(descriptor)
            val totalPages = renderer.pageCount
            val processed = minOf(totalPages, maxPages)
            val builder = StringBuilder()
            for (index in 0 until processed) {
                val page = renderer.openPage(index)
                try {
                    val targetWidth = (page.width * 200 / 72).coerceIn(800, 2200)
                    val targetHeight = (page.height * targetWidth / page.width.coerceAtLeast(1)).coerceAtLeast(1)
                    val bitmap = Bitmap.createBitmap(targetWidth, targetHeight, Bitmap.Config.ARGB_8888)
                    Canvas(bitmap).drawColor(Color.WHITE)
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    val text = recognizeBitmap(bitmap)
                    bitmap.recycle()
                    if (text.isNotBlank()) {
                        if (builder.isNotEmpty()) builder.append("\n\n")
                        builder.append("--- Halaman ").append(index + 1).append(" ---\n").append(text.trim())
                    }
                } finally {
                    page.close()
                }
            }
            JSONObject()
                .put("ok", true)
                .put("text", builder.toString())
                .put("pages_total", totalPages)
                .put("pages_processed", processed)
                .toString()
        } catch (error: Exception) {
            errorJson(error.message ?: error.javaClass.simpleName)
        } finally {
            try { renderer?.close() } catch (_: Exception) {}
            try { descriptor?.close() } catch (_: Exception) {}
            try { tempFile?.delete() } catch (_: Exception) {}
        }
    }

    private fun recognizeBitmap(bitmap: Bitmap): String {
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        try {
            val image = InputImage.fromBitmap(bitmap, 0)
            val result = Tasks.await(recognizer.process(image), 60, TimeUnit.SECONDS)
            return result.text.trim()
        } finally {
            recognizer.close()
        }
    }

    private fun scaleBitmap(bitmap: Bitmap, maxDimension: Int): Bitmap {
        val largest = maxOf(bitmap.width, bitmap.height)
        if (largest <= maxDimension) return bitmap
        val scale = maxDimension.toFloat() / largest.toFloat()
        val width = (bitmap.width * scale).toInt().coerceAtLeast(1)
        val height = (bitmap.height * scale).toInt().coerceAtLeast(1)
        return Bitmap.createScaledBitmap(bitmap, width, height, true)
    }

    private fun errorJson(message: String): String {
        return JSONObject().put("ok", false).put("error", message).toString()
    }
}
