// CHSS: Stockfish 19 inside the app process, for the ChssEngines plugin.
//
// The engine is upstream Stockfish (official sf_19 tag, unmodified). It
// reads UCI commands from std::cin and writes to std::cout; here both
// streams get buffers of their own, so the engine's UCI loop runs in a
// native thread of the app and talks to Java through two line queues:
//
//   Java  --nativeSend(line)-->  InQueue  --std::cin-->   UCIEngine::loop()
//   Java  <--nativeReadLine()--  OutQueue <--std::cout--  engine and search threads
//
// A reader thread on the Java side (Stockfish.java) calls nativeReadLine()
// in a loop and passes every line to the WebView as one event.
//
// Replacing the stream buffers needs no change to Stockfish: everything it
// prints goes through std::cout (sync_cout, and the few direct writes in
// uci.cpp and misc.cpp), and it reads only std::cin. Only one engine runs at
// a time, so the process-wide streams are not shared with anything else (an
// Android app has no use for its stdin and stdout). The same idea as
// veloce/capacitor-stockfish (stockfish-jni.cpp, GPL-3.0); the start-up
// mirrors upstream's src/main.cpp, as lichess-org/dart-multistockfish's shim
// does. CHSS is GPL-3.0 as well.

#include <jni.h>
#include <pthread.h>

#include <condition_variable>
#include <deque>
#include <iostream>
#include <memory>
#include <mutex>
#include <streambuf>
#include <string>
#include <utility>
#include <vector>

#include "attacks.h"
#include "misc.h"
#include "position.h"
#include "tune.h"
#include "uci.h"

#include "chss_stockfish.h"

#ifdef __ANDROID__
    #include <android/log.h>
    #define CHSS_LOG(...) __android_log_print(ANDROID_LOG_INFO, "chss-stockfish", __VA_ARGS__)
#else
    #include <cstdio>
    #define CHSS_LOG(...) (std::fprintf(stderr, __VA_ARGS__), std::fputc('\n', stderr))
#endif

namespace {

// std::cin's buffer: whole lines pushed from Java, read by the UCI loop's
// getline(). Blocks while empty; end of file once closed and empty, which
// the UCI loop takes as "quit".
class InQueue final: public std::streambuf {
   public:
    void push(std::string line) {
        std::lock_guard<std::mutex> lock(mutex);
        if (closed)
            return;
        line += '\n';
        lines.push_back(std::move(line));
        ready.notify_one();
    }

    void close() {
        std::lock_guard<std::mutex> lock(mutex);
        closed = true;
        ready.notify_all();
    }

    // Only while no engine is running.
    void reset() {
        std::lock_guard<std::mutex> lock(mutex);
        lines.clear();
        current.clear();
        closed = false;
        setg(nullptr, nullptr, nullptr);
    }

   protected:
    int_type underflow() override {
        if (gptr() < egptr())
            return traits_type::to_int_type(*gptr());
        std::unique_lock<std::mutex> lock(mutex);
        ready.wait(lock, [this] { return !lines.empty() || closed; });
        if (lines.empty())
            return traits_type::eof();
        current = std::move(lines.front());
        lines.pop_front();
        setg(&current[0], &current[0], &current[0] + current.size());
        return traits_type::to_int_type(*gptr());
    }

   private:
    std::mutex              mutex;
    std::condition_variable ready;
    std::deque<std::string> lines;
    std::string             current;
    bool                    closed = false;
};

// std::cout's buffer: collects characters into lines (search threads write
// under Stockfish's IO lock, but the buffer locks too) and hands complete
// lines to Java. A line still unfinished is kept until its '\n'.
class OutQueue final: public std::streambuf {
   public:
    // Blocks until a line is there; false once closed and drained.
    bool pop(std::string& line) {
        std::unique_lock<std::mutex> lock(mutex);
        ready.wait(lock, [this] { return !lines.empty() || closed; });
        if (lines.empty())
            return false;
        line = std::move(lines.front());
        lines.pop_front();
        return true;
    }

    void close() {
        std::lock_guard<std::mutex> lock(mutex);
        closed = true;
        ready.notify_all();
    }

    // Only while no engine is running and no reader is waiting.
    void reset() {
        std::lock_guard<std::mutex> lock(mutex);
        lines.clear();
        partial.clear();
        closed = false;
    }

   protected:
    int_type overflow(int_type c) override {
        if (traits_type::eq_int_type(c, traits_type::eof()))
            return traits_type::not_eof(c);
        const char ch = traits_type::to_char_type(c);
        std::lock_guard<std::mutex> lock(mutex);
        put(ch);
        return c;
    }

    std::streamsize xsputn(const char* s, std::streamsize n) override {
        std::lock_guard<std::mutex> lock(mutex);
        for (std::streamsize i = 0; i < n; ++i)
            put(s[i]);
        return n;
    }

    int sync() override { return 0; }

   private:
    void put(char ch) {
        if (ch == '\n')
        {
            lines.push_back(std::move(partial));
            partial.clear();
            ready.notify_one();
        }
        else if (ch != '\r')
            partial += ch;
    }

    std::mutex              mutex;
    std::condition_variable ready;
    std::deque<std::string> lines;
    std::string             partial;
    bool                    closed = false;
};

InQueue  inQueue;
OutQueue outQueue;

std::mutex       stateMutex;
bool             running = false;
pthread_t        engineThread;
std::string      argv0;
std::streambuf*  savedIn  = nullptr;
std::streambuf*  savedOut = nullptr;

// Upstream's src/main.cpp, minus the command line: argv[0] is a path in
// the directory that holds the network file, which Stockfish searches for
// its default net (Engine's binaryDirectory).
void* engine_main(void*) {
    using namespace Stockfish;

    std::cout << engine_info() << std::endl;

    Attacks::init();
    Position::init();

    {
        std::vector<char> arg0(argv0.begin(), argv0.end());
        arg0.push_back('\0');
        char* argv[] = {arg0.data(), nullptr};

        auto cli = CommandLine(1, argv);
        auto uci = std::make_unique<UCIEngine>(std::move(cli));

        Tune::init(uci->engine_options());

        uci->loop();
        // Leaving the scope joins the search threads.
    }

    std::cout.flush();
    outQueue.close();
    return nullptr;
}

std::string from_java(JNIEnv* env, jstring s) {
    if (!s)
        return {};
    const char* chars = env->GetStringUTFChars(s, nullptr);
    std::string out(chars ? chars : "");
    if (chars)
        env->ReleaseStringUTFChars(s, chars);
    return out;
}

}  // namespace

namespace chss {

// Starts the engine thread; `commands` are queued before anything sent later.
bool stockfish_start(const char* binaryPath, const std::vector<std::string>& commands) {
    std::lock_guard<std::mutex> lock(stateMutex);
    if (running)
        return true;
    inQueue.reset();
    outQueue.reset();
    for (const auto& c : commands)
        inQueue.push(c);
    argv0    = binaryPath;
    savedIn  = std::cin.rdbuf(&inQueue);
    savedOut = std::cout.rdbuf(&outQueue);

    // Stockfish's own search threads get a large stack; give the UCI thread
    // (which also builds the engine and loads the network) the same 8 MiB.
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setstacksize(&attr, 8 * 1024 * 1024);
    const int rc = pthread_create(&engineThread, &attr, engine_main, nullptr);
    pthread_attr_destroy(&attr);
    if (rc != 0)
    {
        std::cin.rdbuf(savedIn);
        std::cout.rdbuf(savedOut);
        CHSS_LOG("could not start the engine thread (%d)", rc);
        return false;
    }
    running = true;
    CHSS_LOG("engine thread started");
    return true;
}

void stockfish_send(const std::string& line) { inQueue.push(line); }

bool stockfish_read_line(std::string& line) { return outQueue.pop(line); }

// Stops any search, ends the UCI loop and waits for the engine thread.
void stockfish_stop() {
    std::lock_guard<std::mutex> lock(stateMutex);
    if (!running)
        return;
    inQueue.push("stop");
    inQueue.push("quit");
    inQueue.close();
    pthread_join(engineThread, nullptr);
    std::cin.rdbuf(savedIn);
    std::cout.rdbuf(savedOut);
    running = false;
    CHSS_LOG("engine thread stopped");
}

}  // namespace chss

extern "C" {

JNIEXPORT jboolean JNICALL Java_io_github_ruskicoder_chss_engines_Stockfish_nativeStart(
  JNIEnv* env, jclass, jstring binaryPath, jobjectArray commands) {
    std::vector<std::string> list;
    const jsize              n = commands ? env->GetArrayLength(commands) : 0;
    for (jsize i = 0; i < n; ++i)
    {
        auto s = static_cast<jstring>(env->GetObjectArrayElement(commands, i));
        list.push_back(from_java(env, s));
        env->DeleteLocalRef(s);
    }
    return chss::stockfish_start(from_java(env, binaryPath).c_str(), list) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT void JNICALL Java_io_github_ruskicoder_chss_engines_Stockfish_nativeSend(JNIEnv* env,
                                                                                   jclass,
                                                                                   jstring line) {
    chss::stockfish_send(from_java(env, line));
}

// Blocks until the engine prints a line; null once the engine has ended.
JNIEXPORT jstring JNICALL
Java_io_github_ruskicoder_chss_engines_Stockfish_nativeReadLine(JNIEnv* env, jclass) {
    std::string line;
    if (!chss::stockfish_read_line(line))
        return nullptr;
    // NewStringUTF takes modified UTF-8: UCI output is ASCII, so anything
    // else is replaced rather than risk an invalid string.
    for (char& c : line)
        if (static_cast<unsigned char>(c) >= 0x80 || c == '\0')
            c = '?';
    return env->NewStringUTF(line.c_str());
}

JNIEXPORT void JNICALL Java_io_github_ruskicoder_chss_engines_Stockfish_nativeStop(JNIEnv*, jclass) {
    chss::stockfish_stop();
}

}  // extern "C"
