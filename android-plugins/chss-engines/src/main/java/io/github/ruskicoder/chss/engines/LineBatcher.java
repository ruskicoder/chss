package io.github.ruskicoder.chss.engines;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/**
 * Groups an engine's output lines so the page gets at most one event per
 * {@link #INTERVAL_MS} instead of one per line: a search prints dozens of
 * `info` lines a second, and every event crosses the Capacitor bridge and
 * wakes the page. Lines that end something the page waits for (bestmove,
 * uciok, readyok) go out at once, with the lines before them. Order is kept:
 * every send happens under the batcher's lock.
 */
final class LineBatcher {

    static final long INTERVAL_MS = 50;

    interface Sink {
        void send(int session, List<String> lines);
    }

    /** One timer thread for all batchers; it only hands lines to the bridge. */
    private static final ScheduledExecutorService TIMER = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "chss-engine-lines");
        t.setDaemon(true);
        return t;
    });

    private final Sink sink;
    private List<String> pending = new ArrayList<>();
    private int pendingSession = -1;
    private long lastSent;
    private ScheduledFuture<?> timer;

    LineBatcher(Sink sink) {
        this.sink = sink;
    }

    static boolean urgent(String line) {
        return line.startsWith("bestmove") || line.equals("uciok") || line.equals("readyok");
    }

    synchronized void add(int session, String line) {
        if (!pending.isEmpty() && session != pendingSession) sendNow();
        pendingSession = session;
        pending.add(line);
        if (urgent(line)) {
            sendNow();
            return;
        }
        if (timer != null) return;
        long wait = lastSent + INTERVAL_MS - System.nanoTime() / 1_000_000;
        if (wait <= 0) {
            sendNow();
            return;
        }
        timer = TIMER.schedule(this::tick, wait, TimeUnit.MILLISECONDS);
    }

    private synchronized void tick() {
        timer = null;
        if (pending.isEmpty()) return;
        long wait = lastSent + INTERVAL_MS - System.nanoTime() / 1_000_000;
        // An older timer that fired after a send: wait for the rest of the interval.
        if (wait > 0) timer = TIMER.schedule(this::tick, wait, TimeUnit.MILLISECONDS);
        else sendNow();
    }

    /** Sends what is waiting, e.g. before an exit event. */
    synchronized void flush() {
        sendNow();
    }

    private void sendNow() {
        cancelTimer();
        if (pending.isEmpty()) return;
        List<String> lines = pending;
        pending = new ArrayList<>();
        lastSent = System.nanoTime() / 1_000_000;
        sink.send(pendingSession, lines);
    }

    private void cancelTimer() {
        if (timer != null) {
            timer.cancel(false);
            timer = null;
        }
    }
}
