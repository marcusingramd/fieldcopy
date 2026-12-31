package net.fieldcopy.app

import net.fieldcopy.app.data.Asset
import net.fieldcopy.app.data.Release
import net.fieldcopy.app.data.Updates
import org.junit.Assert.assertEquals
import org.junit.Test

class UpdatesTest {
    private fun release(tag: String, draft: Boolean = false, file: String = "a.apk") =
        Release(tag, "page", draft, listOf(Asset("a.exe", "exe"), Asset(file, "$tag $file")))

    private fun newest(vararg releases: Release) = Updates.newest(releases.toList(), "0.3.0")?.version

    @Test
    fun findsTheNewest() {
        assertEquals("0.10.0", newest(release("app-v0.4.0"), release("app-v0.10.0"), release("app-v0.9.1")))
        assertEquals(null, newest(release("app-v0.3.0"), release("app-v0.2.9"), release("v9.0.0"), release("app-v0.4.0", draft = true)))
        // One that is only for other devices.
        assertEquals(null, newest(release("app-v0.4.0", file = "a.deb")))
        assertEquals(null, newest())
    }
}
