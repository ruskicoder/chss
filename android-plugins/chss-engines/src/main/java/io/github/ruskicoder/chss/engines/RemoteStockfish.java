package io.github.ruskicoder.chss.engines;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import java.io.File;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;

/**
 * The app's side of StockfishService: binds it, sends it UCI commands and
 * passes its lines on. Everything runs on a thread of its own, in order.
 */
final class RemoteStockfish {

    interface Started {
        void started(int session, String library);

        void failed(String message);
    }

    interface Listener {
        void onLine(int session, String line);

        /** The engine's process ended (killed for memory, or crashed). */
        void onExit(String message);
    }

    private final Context context;
    private final Listener listener;
    private final Handler handler;
    private final Messenger replies;
    private final ArrayDeque<Started> starting = new ArrayDeque<>();
    /** Messages sent before the service was connected. */
    private final List<Message> waiting = new ArrayList<>();
    private Messenger service;
    private ServiceConnection connection;
    private int session = -1;

    RemoteStockfish(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
        HandlerThread thread = new HandlerThread("chss-stockfish2-client");
        thread.start();
        handler = new Handler(thread.getLooper());
        replies = new Messenger(new Handler(thread.getLooper(), this::onReply));
    }

    void start(File netDir, int threads, int hash, boolean dotProduct, Started cb) {
        handler.post(() -> {
            starting.add(cb);
            Message m = Message.obtain(null, StockfishService.MSG_START);
            Bundle b = new Bundle();
            b.putString("netDir", netDir.getPath());
            b.putInt("threads", threads);
            b.putInt("hash", hash);
            b.putBoolean("dotProduct", dotProduct);
            m.setData(b);
            m.replyTo = replies;
            bind();
            deliver(m);
        });
    }

    void send(String line) {
        handler.post(() -> {
            if (connection == null) return;
            Message m = Message.obtain(null, StockfishService.MSG_SEND);
            Bundle b = new Bundle();
            b.putString("line", line);
            m.setData(b);
            deliver(m);
        });
    }

    void stop() {
        handler.post(() -> {
            if (connection == null) return;
            deliver(Message.obtain(null, StockfishService.MSG_STOP));
            unbind();
            session = -1;
            failStarts("stopped");
        });
    }

    private void bind() {
        if (connection != null) return;
        connection = new ServiceConnection() {
            @Override
            public void onServiceConnected(ComponentName name, IBinder binder) {
                handler.post(() -> {
                    if (connection != this) return;
                    service = new Messenger(binder);
                    for (Message m : waiting) send(m);
                    waiting.clear();
                });
            }

            @Override
            public void onServiceDisconnected(ComponentName name) {
                handler.post(() -> {
                    if (connection != this) return;
                    lost("the evaluation engine's process ended");
                });
            }

            @Override
            public void onBindingDied(ComponentName name) {
                handler.post(() -> {
                    if (connection != this) return;
                    lost("the evaluation engine's process ended");
                });
            }
        };
        Intent intent = new Intent(context, StockfishService.class);
        // BIND_IMPORTANT: the engine's process is as important as the app while the app is in front.
        if (!context.bindService(intent, connection, Context.BIND_AUTO_CREATE | Context.BIND_IMPORTANT)) {
            connection = null;
            failStarts("the evaluation engine could not be started");
        }
    }

    private void lost(String message) {
        unbind();
        failStarts(message);
        if (session >= 0) listener.onExit(message);
        session = -1;
    }

    private void unbind() {
        if (connection != null) {
            try {
                context.unbindService(connection);
            } catch (IllegalArgumentException e) {
                // Not bound any more.
            }
        }
        connection = null;
        service = null;
        waiting.clear();
    }

    private void failStarts(String message) {
        Started cb;
        while ((cb = starting.poll()) != null) cb.failed(message);
    }

    private void deliver(Message m) {
        if (service == null) waiting.add(m);
        else send(m);
    }

    private void send(Message m) {
        try {
            service.send(m);
        } catch (RemoteException e) {
            lost("the evaluation engine's process ended");
        }
    }

    private boolean onReply(Message m) {
        switch (m.what) {
            case StockfishService.MSG_LINE:
                if (m.arg1 == session) listener.onLine(session, m.getData().getString("line", ""));
                return true;
            case StockfishService.MSG_STARTED: {
                session = m.arg1;
                Started cb = starting.poll();
                if (cb != null) cb.started(m.arg1, m.getData().getString("library", ""));
                return true;
            }
            case StockfishService.MSG_FAILED: {
                Started cb = starting.poll();
                if (cb != null) cb.failed(m.getData().getString("message", "did not start"));
                return true;
            }
            default:
                return false;
        }
    }
}
