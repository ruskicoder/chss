#!/bin/sh
# Builds Stockfish 19 with the CHSS shim for this computer (x86-64 with
# SSE4.1 and POPCNT, the flags of the app's x86_64 build) and runs shim_test.
#   run_shim_test.sh <stockfish-source-dir> <dir-with-the-nnue-file>
set -eu
src="$1"; net="$2"
here="$(cd "$(dirname "$0")" && pwd)"
cpp="$here/../src/main/cpp"
out="${TMPDIR:-/tmp}/chss-shim-test"
mkdir -p "$out"
for f in $(find "$src/src" -name '*.cpp' ! -name main.cpp ! -path '*/universal/*') "$cpp/chss_stockfish.cpp" "$here/shim_test.cpp"; do
  o="$out/$(echo "$f" | tr '/' '_').o"
  [ "$o" -nt "$f" ] || echo "c++ -c $f -o $o"
done | xargs -P "$(nproc)" -I{} sh -c "{} -std=c++17 -O3 -fno-exceptions -DNDEBUG -DUSE_PTHREADS -DNNUE_EMBEDDING_OFF -DIS_64BIT -DUSE_POPCNT -mpopcnt -DUSE_SSE41 -msse4.1 -DUSE_SSSE3 -mssse3 -DUSE_SSE2 -msse -I$src/src -I$cpp -I${JAVA_HOME:-/usr/lib/jvm/default-java}/include -I${JAVA_HOME:-/usr/lib/jvm/default-java}/include/linux"
c++ -o "$out/shim_test" "$out"/*.o -pthread
"$out/shim_test" "$net"
