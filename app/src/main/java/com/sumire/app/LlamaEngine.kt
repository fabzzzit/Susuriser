package com.sumire.app

object LlamaEngine {
    fun interface Callback { fun token(bytes: ByteArray) }
    init { System.loadLibrary("sumire") }
    external fun load(path: String, ctx: Int, threads: Int, batch: Int, mmap: Boolean, mlock: Boolean): Boolean
    external fun generate(system: String, user: String, temp: Float, max: Int, grammar: String, cb: Callback): Int
    external fun unload()
}
