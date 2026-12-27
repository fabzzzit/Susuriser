#include <jni.h>
#include <string>
#include <vector>
#include "llama.h"
static llama_model *M = nullptr;
static llama_context *C = nullptr;
static std::string str(JNIEnv *e, jstring s) {
    const char *c = e->GetStringUTFChars(s, nullptr); std::string r(c); e->ReleaseStringUTFChars(s, c); return r;
}
static void release() { if (C) llama_free(C); if (M) llama_model_free(M); C = nullptr; M = nullptr; }
extern "C" JNIEXPORT void JNICALL Java_com_sumire_app_LlamaEngine_unload(JNIEnv *, jobject) { release(); }
extern "C" JNIEXPORT jboolean JNICALL Java_com_sumire_app_LlamaEngine_load(JNIEnv *e, jobject, jstring path, jint ctx, jint threads, jint batch, jboolean mmap, jboolean mlock) {
    release(); llama_backend_init();
    auto mp = llama_model_default_params(); mp.use_mmap = mmap; mp.use_mlock = mlock;
    M = llama_model_load_from_file(str(e, path).c_str(), mp);
    if (!M) return false;
    auto cp = llama_context_default_params();
    cp.n_ctx = ctx; cp.n_batch = batch; cp.n_threads = threads; cp.n_threads_batch = threads;
    C = llama_init_from_model(M, cp);
    if (!C) release();
    return C != nullptr;
}
extern "C" JNIEXPORT jint JNICALL Java_com_sumire_app_LlamaEngine_generate(JNIEnv *e, jobject, jstring sys, jstring user, jfloat temp, jint max, jstring grammar, jobject cb) {
    if (!C) return -1;
    std::string s = str(e, sys), u = str(e, user);
    llama_chat_message msg[2] = {{"system", s.c_str()}, {"user", u.c_str()}};
    const char *t = llama_model_chat_template(M, nullptr);
    if (!t) t = "chatml";
    int len = llama_chat_apply_template(t, msg, 2, true, nullptr, 0);
    if (len <= 0) return -1;
    std::vector<char> p(len);
    llama_chat_apply_template(t, msg, 2, true, p.data(), len);
    const llama_vocab *v = llama_model_get_vocab(M);
    std::vector<llama_token> tk(len + 8);
    int n = llama_tokenize(v, p.data(), len, tk.data(), tk.size(), true, true);
    if (n <= 0 || n >= (int) llama_n_ctx(C)) return -2;
    llama_memory_clear(llama_get_memory(C), true);
    int nb = llama_n_batch(C);
    for (int i = 0; i < n; i += nb)
        if (llama_decode(C, llama_batch_get_one(tk.data() + i, n - i < nb ? n - i : nb))) return -1;
    llama_sampler *sm = llama_sampler_chain_init(llama_sampler_chain_default_params());
    std::string gr = str(e, grammar);
    if (!gr.empty()) {
        llama_sampler *gs = llama_sampler_init_grammar(v, gr.c_str(), "root");
        if (!gs) { llama_sampler_free(sm); return -1; }
        llama_sampler_chain_add(sm, gs);
    }
    if (temp <= 0) llama_sampler_chain_add(sm, llama_sampler_init_greedy());
    else {
        llama_sampler_chain_add(sm, llama_sampler_init_temp(temp));
        llama_sampler_chain_add(sm, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
    }
    jmethodID m = e->GetMethodID(e->GetObjectClass(cb), "token", "([B)V");
    int out = 0;
    while (out < max && n + out < (int) llama_n_ctx(C)) {
        llama_token id = llama_sampler_sample(sm, C, -1);
        if (llama_vocab_is_eog(v, id)) break;
        char buf[256];
        int k = llama_token_to_piece(v, id, buf, sizeof buf, 0, false);
        if (k > 0) {
            jbyteArray a = e->NewByteArray(k);
            e->SetByteArrayRegion(a, 0, k, (const jbyte *) buf);
            e->CallVoidMethod(cb, m, a); e->DeleteLocalRef(a);
        }
        out++;
        if (llama_decode(C, llama_batch_get_one(&id, 1))) break;
    }
    llama_sampler_free(sm);
    return out;
}
