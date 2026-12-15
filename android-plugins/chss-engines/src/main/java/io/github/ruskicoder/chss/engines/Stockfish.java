package io.github.ruskicoder.chss.engines;

import java.io.File;

/**
 * Stockfish 19 running in a native thread of the app (src/main/cpp/chss_stockfish.cpp).
 * One engine at a time. Every line the engine prints goes to the listener,
 * from a reader thread of its own.
 */
final class Stockfish {

    interface Listener {
        /** One line of UCI output; {@code session} is the one {@link #start} returned. */
        void onLine(int session, String line);
    }

    private static String library;

    /**
     * Loads the engine library: the build for CPUs with the Armv8.2 dot product
     * where there is one and the CPU has it, else the plain build of the ABI.
     * Returns the library's name.
     */
    static synchronized String load(boolean dotProduct) {
        if (library != null) return library;
        if (dotProduct) {
            try {
                System.loadLibrary("chss_stockfish_dotprod");
                return library = "chss_stockfish_dotprod";
            } catch (UnsatisfiedLinkError e) {
                // Not built for this ABI: the plain build below.
            }
        }
        System.loadLibrary("chss_stockfish");
        return library = "chss_stockfish";
    }

    private static native boolean nativeStart(String binaryPath, String[] commands);

    private static native void nativeSend(String line);

    private static native String nativeReadLine();

    private static native void nativeStop();

    private Thread reader;
    private int session;
    private boolean running;

    /**
     * Starts the engine if it is not running. {@code netDir} holds the network
     * file under its default name; Threads and Hash are set before any later
     * command, which can still change them with setoption.
     * Returns the session number its lines carry.
     */
    synchronized int start(File netDir, int threads, int hashMb, Listener listener) {
        if (running) return session;
        String[] first = {
            "setoption name Threads value " + threads,
            "setoption name Hash value " + hashMb,
        };
        // Stockfish looks for its network next to its "binary" (argv[0]).
        if (!nativeStart(new File(netDir, "stockfish").getPath(), first)) {
            throw new IllegalStateException("could not start the engine thread");
        }
        running = true;
        final int s = ++session;
        reader = new Thread(() -> {
            String line;
            while ((line = nativeReadLine()) != null) listener.onLine(s, line);
        }, "chss-stockfish-output");
        reader.start();
        return s;
    }

    synchronized boolean running() {
        return running;
    }

    /** Sends one UCI command (ignored if the engine is not running). */
    void send(String line) {
        synchronized (this) {
            if (!running) return;
        }
        nativeSend(line);
    }

    /** Stops any search, ends the engine and waits until its last line has been passed on. */
    synchronized void stop() {
        if (!running) return;
        nativeStop();
        try {
            reader.join();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        reader = null;
        running = false;
    }
}
