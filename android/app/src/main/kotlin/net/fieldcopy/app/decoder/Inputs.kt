package net.fieldcopy.app.decoder

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager

data class Input(val id: String, val name: String)

/** Where sound can come from. */
object Inputs {
    private val NAMES = mapOf(
        AudioDeviceInfo.TYPE_BUILTIN_MIC to "Microphone",
        AudioDeviceInfo.TYPE_WIRED_HEADSET to "Headset",
        AudioDeviceInfo.TYPE_LINE_ANALOG to "Line in",
        AudioDeviceInfo.TYPE_USB_DEVICE to "USB",
        AudioDeviceInfo.TYPE_USB_HEADSET to "USB",
    )

    /** One of each, as a phone lists each of its microphones. */
    fun devices(context: Context): List<AudioDeviceInfo> =
        (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager)
            .getDevices(AudioManager.GET_DEVICES_INPUTS)
            .filter { it.type in NAMES }
            .distinctBy(::idOf)

    fun list(context: Context) = devices(context).map { Input(idOf(it), nameOf(it)) }

    /** The same each time it is connected. */
    fun idOf(device: AudioDeviceInfo) = "${device.type}:${nameOf(device)}"

    private fun nameOf(device: AudioDeviceInfo): String {
        val name = NAMES[device.type] ?: "Input"
        return if (name == "USB") device.productName.toString().ifBlank { "USB" } else name
    }
}
