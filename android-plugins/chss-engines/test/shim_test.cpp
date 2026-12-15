// Desktop test of the engine thread in src/main/cpp/chss_stockfish.cpp (not
// part of the app): builds Stockfish 19 with the shim for this computer, then
// runs searches through the shim's queues, stops and starts it again.
//
//   android-plugins/chss-engines/test/run_shim_test.sh <stockfish-src> <net-dir>

#include <chrono>
#include <cstdio>
#include <string>
#include <vector>

#include "chss_stockfish.h"

static int failures = 0;
#define CHECK(c, ...) \
    do { if (!(c)) { std::printf("FAIL " __VA_ARGS__); std::printf("\n"); ++failures; } } while (0)

// Reads lines until one starts with `prefix`; returns it ("" at end of output).
static std::string read_until(const std::string& prefix, std::vector<std::string>* all = nullptr) {
    std::string line;
    while (chss::stockfish_read_line(line)) {
        if (all) all->push_back(line);
        if (line.rfind(prefix, 0) == 0) return line;
    }
    return "";
}

static void session(const std::string& binary, int round) {
    const auto t0 = std::chrono::steady_clock::now();
    CHECK(chss::stockfish_start(binary.c_str(), {"setoption name Threads value 2", "setoption name Hash value 64"}),
          "start (round %d)", round);
    chss::stockfish_send("uci");
    std::vector<std::string> lines;
    CHECK(read_until("uciok", &lines) == "uciok", "no uciok (round %d)", round);
    CHECK(!lines.empty() && lines[0].rfind("Stockfish 19", 0) == 0, "first line is not the engine name: %s",
          lines.empty() ? "" : lines[0].c_str());
    chss::stockfish_send("isready");
    CHECK(read_until("readyok") == "readyok", "no readyok");
    const double startMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();

    chss::stockfish_send("position fen r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3");
    chss::stockfish_send("go movetime 2000");
    std::vector<std::string> search;
    const std::string best = read_until("bestmove", &search);
    CHECK(best.size() >= 13, "no bestmove: '%s'", best.c_str());
    std::string lastInfo;
    for (auto& l : search) if (l.find(" nps ") != std::string::npos) lastInfo = l;
    CHECK(lastInfo.find("string NNUE evaluation using") == std::string::npos, "unexpected");
    bool nnue = false;
    for (auto& l : search) if (l.find("NNUE evaluation using") != std::string::npos) nnue = true;
    CHECK(nnue, "no 'NNUE evaluation using' line: the network did not load");
    auto nps = lastInfo.substr(lastInfo.find(" nps ") + 5);
    std::printf("round %d: ready after %.0f ms, %s, nps %s\n", round, startMs, best.c_str(),
                nps.substr(0, nps.find(' ')).c_str());

    // stop during an infinite search, then quit through stockfish_stop().
    chss::stockfish_send("go infinite");
    chss::stockfish_send("stop");
    CHECK(read_until("bestmove").rfind("bestmove", 0) == 0, "stop gave no bestmove");
    chss::stockfish_send("go infinite");  // still searching when stopped
    chss::stockfish_stop();
    std::string rest;
    while (chss::stockfish_read_line(rest)) {}
}

int main(int argc, char** argv) {
    if (argc < 2) { std::printf("usage: shim_test <net-dir>\n"); return 2; }
    const std::string binary = std::string(argv[1]) + "/stockfish";
    for (int round = 1; round <= 2; ++round) session(binary, round);
    std::printf(failures ? "shim test: FAILED\n" : "shim test: passed\n");
    return failures ? 1 : 0;
}
