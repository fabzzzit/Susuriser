package com.sumire.app

import java.io.File

object StorageManager {
    fun init(root: File) = listOf("memory", "learnings", "models").forEach { File(root, it).mkdirs() }
    fun list(root: File, label: String): String {
        val dir = File(root, if (label == "Memoria") "memory" else "learnings")
        return dir.list()?.joinToString("\n")?.ifEmpty { null } ?: "$label: vacía"
    }
}
