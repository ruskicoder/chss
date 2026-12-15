# CHSS: Stockfish 19 as a shared library of the app, built by the Android
# Gradle Plugin with the NDK for each ABI. The sources are the official sf_19
# release, fetched (and checked against its commit) by the fetchStockfish task
# in ../../../build.gradle and passed in as STOCKFISH_SRC. Follows the CMake
# build of lichess-org/dart-multistockfish (pkgs/multistockfish_chess/android),
# with upstream's Makefile flags for each architecture.
#
#   arm64-v8a    libchss_stockfish.so          armv8:         -DUSE_NEON=8 -DUSE_POPCNT
#                libchss_stockfish_dotprod.so  armv8-dotprod: also -march=armv8.2-a+dotprod
#                                              -DUSE_NEON_DOTPROD (picked at run time
#                                              where the CPU has the dot product)
#   x86_64       libchss_stockfish.so          x86-64-sse41-popcnt (the Android x86_64
#                                              ABI guarantees SSE4.2 and POPCNT)
#   armeabi-v7a  libchss_stockfish.so          armv7-neon:    -DUSE_NEON=7 -DUSE_POPCNT
#
# Every build type is optimised (-O3, LTO): the debuggable APKs tested on the
# emulator must play at the release speed. The network is not embedded
# (-DNNUE_EMBEDDING_OFF): it is one asset of the app, shared by every ABI.

cmake_minimum_required(VERSION 3.18)
project(chss_engines LANGUAGES CXX)

if(NOT STOCKFISH_SRC OR NOT EXISTS "${STOCKFISH_SRC}/src/uci.cpp")
  message(FATAL_ERROR "STOCKFISH_SRC (${STOCKFISH_SRC}) is not a Stockfish source tree: run the fetchStockfish task")
endif()

file(GLOB_RECURSE SF_SOURCES "${STOCKFISH_SRC}/src/*.cpp")
# main.cpp is replaced by chss_stockfish.cpp; universal/ is upstream's macOS
# universal-binary build and is not part of a normal build.
list(FILTER SF_SOURCES EXCLUDE REGEX "/src/main\\.cpp$")
list(FILTER SF_SOURCES EXCLUDE REGEX "/src/universal/")

set(SF_COMMON_FLAGS
  -std=c++17 -O3 -funroll-loops -fno-exceptions -DNDEBUG
  -DUSE_PTHREADS -DNNUE_EMBEDDING_OFF -flto
  -Wno-unused-command-line-argument)

if(ANDROID_ABI STREQUAL "arm64-v8a")
  set(SF_ARCH_FLAGS -DIS_64BIT -DUSE_POPCNT -DUSE_NEON=8)
elseif(ANDROID_ABI STREQUAL "x86_64")
  set(SF_ARCH_FLAGS -DIS_64BIT -DUSE_POPCNT -mpopcnt -DUSE_SSE41 -msse4.1 -DUSE_SSSE3 -mssse3 -DUSE_SSE2 -msse)
elseif(ANDROID_ABI STREQUAL "armeabi-v7a")
  set(SF_ARCH_FLAGS -DUSE_POPCNT -DUSE_NEON=7 -mfpu=neon)
else()
  message(FATAL_ERROR "No Stockfish build for ${ANDROID_ABI}")
endif()

function(chss_stockfish_library name)
  add_library(${name} SHARED chss_stockfish.cpp ${SF_SOURCES})
  target_include_directories(${name} PRIVATE "${STOCKFISH_SRC}/src" "${CMAKE_CURRENT_SOURCE_DIR}")
  target_compile_options(${name} PRIVATE ${SF_COMMON_FLAGS} ${ARGN} -fvisibility=hidden)
  # Android 15 and later can use 16 KB pages.
  target_link_options(${name} PRIVATE -flto -O3 "-Wl,-z,max-page-size=16384" -Wl,--gc-sections)
  target_link_libraries(${name} PRIVATE log)
  if(ANDROID_ABI STREQUAL "armeabi-v7a")
    target_link_libraries(${name} PRIVATE atomic)
  endif()
endfunction()

chss_stockfish_library(chss_stockfish ${SF_ARCH_FLAGS})
if(ANDROID_ABI STREQUAL "arm64-v8a")
  chss_stockfish_library(chss_stockfish_dotprod ${SF_ARCH_FLAGS} -march=armv8.2-a+dotprod -DUSE_NEON_DOTPROD)
endif()
