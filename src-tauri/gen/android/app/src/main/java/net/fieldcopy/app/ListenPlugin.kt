package net.fieldcopy.app

import android.Manifest
import android.app.Activity
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.PermissionState
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class StartArgs {
  var input: String = ""
}

private const val MICROPHONE = "microphone"
private const val NOTIFICATIONS = "notifications"

/** Lets the native code ask for the microphone and start the service that listens. */
@TauriPlugin(
  permissions = [
    Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = MICROPHONE),
    Permission(strings = ["android.permission.POST_NOTIFICATIONS"], alias = NOTIFICATIONS)
  ]
)
class ListenPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun inputs(invoke: Invoke) {
    val list = JSArray()
    for (device in inputDevices(activity)) {
      list.put(JSObject().apply {
        put("id", idOf(device))
        put("name", nameOf(device))
      })
    }
    invoke.resolve(JSObject().apply { put("inputs", list) })
  }

  @Command
  fun start(invoke: Invoke) {
    if (getPermissionState(MICROPHONE) == PermissionState.GRANTED) return listen(invoke)
    // The notification says that it is listening, and can be refused without harm.
    val wanted =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) arrayOf(MICROPHONE, NOTIFICATIONS)
      else arrayOf(MICROPHONE)
    requestPermissionForAliases(wanted, invoke, "onPermission")
  }

  @PermissionCallback
  fun onPermission(invoke: Invoke) {
    if (getPermissionState(MICROPHONE) == PermissionState.GRANTED) listen(invoke) else finish(invoke, "denied")
  }

  @Command
  fun stop(invoke: Invoke) {
    ListenService.stop(activity)
    invoke.resolve()
  }

  private fun listen(invoke: Invoke) {
    val input = invoke.parseArgs(StartArgs::class.java).input
    ListenService.start(activity, input) { problem -> finish(invoke, problem) }
  }

  private fun finish(invoke: Invoke, problem: String?) {
    invoke.resolve(JSObject().apply {
      put("rate", ListenService.RATE)
      put("problem", problem)
    })
  }

  companion object {
    private val NAMES = mapOf(
      AudioDeviceInfo.TYPE_BUILTIN_MIC to "Microphone",
      AudioDeviceInfo.TYPE_WIRED_HEADSET to "Headset",
      AudioDeviceInfo.TYPE_LINE_ANALOG to "Line in",
      AudioDeviceInfo.TYPE_USB_DEVICE to "USB",
      AudioDeviceInfo.TYPE_USB_HEADSET to "USB"
    )

    /** One of each, as a phone lists each of its microphones. */
    fun inputDevices(activity: android.content.Context): List<AudioDeviceInfo> =
      (activity.getSystemService(android.content.Context.AUDIO_SERVICE) as AudioManager)
        .getDevices(AudioManager.GET_DEVICES_INPUTS)
        .filter { it.type in NAMES }
        .distinctBy { idOf(it) }

    /** The same each time it is connected. */
    fun idOf(device: AudioDeviceInfo) = "${device.type}:${nameOf(device)}"

    private fun nameOf(device: AudioDeviceInfo): String {
      val name = NAMES[device.type] ?: "Input"
      return if (name == "USB") device.productName.toString().ifBlank { "USB" } else name
    }
  }
}
