package net.fieldcopy.app.decoder

/** The decoder in android/core. Every handle comes from `open`, and must not be used after `close`. */
object Native {
    init {
        System.loadLibrary("fieldcopy")
    }

    external fun open(mode: String): Long
    external fun close(handle: Long)
    external fun details(handle: Long): String?
    external fun set(handle: Long, settings: String): String?

    /** Returns the sound as the decoder gets it, at 9600 samples a second. */
    external fun hear(handle: Long, samples: ShortArray, count: Int, rate: Int): ShortArray?
    external fun tick(handle: Long, now: Double): String?
    external fun end(handle: Long, now: Double): String?
    external fun picture(handle: Long, out: FloatArray): Int
}
