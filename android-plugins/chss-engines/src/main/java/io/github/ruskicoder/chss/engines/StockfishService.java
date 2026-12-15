package io.github.ruskicoder.chss.engines;

import android.app.Service;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.util.Log;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * The second Stockfish, for evaluations, in a process of its own
 * (":stockfish2" in the AndroidManifest). Stockfish reads and writes the
 * process's std::cin and std::cout, so two engines cannot share one process.
 * The app binds it from ChssEnginesPlugin through RemoteStockfish and talks
 * to it with Messenger messages: one per UCI command, one per line of output.
 */
public final class StockfishService extends Service {

    static final int MSG_START = 1;
    static final int MSG_SEND = 2;
    static final int MSG_STOP = 3;
    static final int MSG_STARTED = 11;
    static final int MSG_FAILED = 12;
    static final int MSG_LINE = 13;

    private static final String TAG = "chss-stockfish2";

    /**
     * The engine and the thread its commands run on belong to the process, not
     * to one instance of the service: when the app binds again, a new instance
     * takes over, and its start comes after the old instance's stop.
     */
    private static final Stockfish engine = new Stockfish();
    /** Start, commands and stop, in the order they came. */
    private static final ExecutorService commands = Executors.newSingleThreadExecutor();
    private volatile Messenger client;
    /** Set in onDestroy: commands still queued on the main thread after it are dropped. */
    private boolean destroyed;
    private final Messenger messenger = new Messenger(new Handler(Looper.getMainLooper(), this::onMessage));

    @Override
    public IBinder onBind(Intent intent) {
        return messenger.getBinder();
    }

    /** Runs a command on the engine's thread, unless the service has ended. */
    private void run(Runnable r) {
        if (destroyed) return;
        try {
            commands.execute(r);
        } catch (RejectedExecutionException e) {
            Log.w(TAG, "command dropped: " + e);
        }
    }

    private boolean onMessage(Message m) {
        if (destroyed) return true;
        Bundle b = m.getData();
        switch (m.what) {
            case MSG_START: {
                client = m.replyTo;
                final String netDir = b.getString("netDir");
                final int threads = b.getInt("threads", 1);
                final int hash = b.getInt("hash", 32);
                final boolean dotProduct = b.getBoolean("dotProduct");
                run(() -> {
                    try {
                        String library = Stockfish.load(dotProduct);
                        int session = engine.start(new File(netDir), threads, hash, (s, line) -> {
                            Bundle d = new Bundle();
                            d.putString("line", line);
                            reply(MSG_LINE, s, d);
                        });
                        Log.i(TAG, "Stockfish started: " + library + ", " + threads + " threads, hash " + hash + " MB");
                        Bundle d = new Bundle();
                        d.putString("library", library);
                        reply(MSG_STARTED, session, d);
                    } catch (Throwable t) {
                        Log.e(TAG, "Stockfish did not start", t);
                        Bundle d = new Bundle();
                        d.putString("message", String.valueOf(t));
                        reply(MSG_FAILED, 0, d);
                    }
                });
                return true;
            }
            case MSG_SEND: {
                final String line = b.getString("line");
                if (line != null) run(() -> engine.send(line));
                return true;
            }
            case MSG_STOP:
                run(engine::stop);
                return true;
            default:
                return false;
        }
    }

    private void reply(int what, int session, Bundle data) {
        Messenger c = client;
        if (c == null) return;
        Message r = Message.obtain(null, what, session, 0);
        r.setData(data);
        try {
            c.send(r);
        } catch (RemoteException e) {
            // The app is gone: nothing to tell.
        }
    }

    @Override
    public boolean onUnbind(Intent intent) {
        client = null;
        run(engine::stop);
        return false;
    }

    @Override
    public void onDestroy() {
        run(engine::stop);
        destroyed = true;
        super.onDestroy();
    }
}
