package org.timonier.target

import android.graphics.Bitmap
import java.io.ByteArrayOutputStream

/** Shrinks a capture so that it stays readable for a model without costing too many tokens. */
internal fun Bitmap.toJpeg(maxSide: Int = 1280): ByteArray {
    val scale = maxSide.toFloat() / maxOf(width, height)
    val small = if (scale >= 1f) this else Bitmap.createScaledBitmap(this, (width * scale).toInt(), (height * scale).toInt(), true)
    return ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 80, it) }.toByteArray()
}
