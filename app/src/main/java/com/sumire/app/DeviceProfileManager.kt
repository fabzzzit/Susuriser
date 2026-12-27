package com.sumire.app

import android.app.ActivityManager
import android.content.Context

object DeviceProfileManager {
    data class Profile(val threads: Int, val ctx: Int, val batch: Int)
    fun detect(c: Context, wanted: Int): Profile {
        val m = ActivityManager.MemoryInfo()
        (c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(m)
        val gb = m.totalMem / 1e9
        val maxCtx = if (gb < 3.5 || m.availMem < 1_200_000_000) 1024 else if (gb < 6) 2048 else 8192
        val threads = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(2, 4)
        return Profile(threads, minOf(wanted, maxCtx), if (gb < 6) 128 else 512)
    }
}
