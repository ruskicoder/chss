// CHSS: the engine thread of chss_stockfish.cpp, for its JNI functions and
// for the desktop test (android-plugins/chss-engines/test/shim_test.cpp).
#pragma once

#include <string>
#include <vector>

namespace chss {

// Starts Stockfish in a native thread. binaryPath: a path in the directory of
// the network file (Stockfish looks for its default net next to its
// "binary"). commands: UCI commands run before anything sent later.
bool stockfish_start(const char* binaryPath, const std::vector<std::string>& commands);
// Queues one UCI command.
void stockfish_send(const std::string& line);
// Blocks for the next line the engine prints; false once the engine has ended.
bool stockfish_read_line(std::string& line);
// Stops any search, ends the UCI loop and joins the engine thread.
void stockfish_stop();

}  // namespace chss
