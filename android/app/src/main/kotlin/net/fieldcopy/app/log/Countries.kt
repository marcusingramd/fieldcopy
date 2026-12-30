package net.fieldcopy.app.log

import android.content.Context

/** Tells the country of a callsign, as src/shack/places.ts. */
class Countries(table: String) {
    private val prefixes = buildMap {
        for (row in table.substringAfter('`').substringBefore('`').lines()) {
            val fields = row.split('|')
            if (fields.size == 5) for (prefix in fields[4].split(' ')) if (prefix.isNotEmpty()) put(prefix, fields[1])
        }
    }

    /** One with a slash, such as EA8/DL1ABC, is where the shorter part says. */
    fun of(call: String): String? {
        val parts = call.split('/')
        // At sea or in the air.
        if ("MM" in parts || "AM" in parts) return null
        val own = parts.filter { it.isNotEmpty() && !HOW.matches(it) }
        if (own.none(CALL::matches)) return null
        val where = own.minBy(String::length)
        return where.indices.reversed().firstNotNullOfOrNull { prefixes[where.substring(0, it + 1)] }
    }

    companion object {
        /** After a slash, these say how someone is on the air and not where. */
        private val HOW = Regex("P|M|MM|AM|A|B|QRP|QRPP|LH|LGT|[0-9]")
        private val CALL = Regex("[A-Z0-9]{1,3}[0-9][A-Z0-9]*[A-Z]")

        /** The table that the site has too, which the build copies. */
        fun load(context: Context) =
            Countries(context.assets.open("entities.ts").bufferedReader().use { it.readText() })
    }
}
