package io.github.ruskicoder.chss.engines;

import android.content.res.AssetManager;
import android.os.Build;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.channels.FileChannel;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * CHSS's engines, native in the app: Stockfish 19 (in a thread of the app
 * process) and the Maia-3 model (ONNX Runtime for Android). The web code
 * calls it through src/engine/native.ts.
 *
 * Stockfish: two engines, 'main' (the bot's, in this process) and 'eval' (the
 * evaluations', in StockfishService's process), where stockfishInfo() says
 * twoEngines; otherwise only 'main'. `engine` defaults to 'main'.
 *   stockfishInfo()         { twoEngines, bigCores, totalMemoryMb, lowRam, threads: { single,
 *                           main, eval }, hash: { main, eval } }
 *   stockfishStart({ engine, threads, hash })
 *                           starts the engine (threads and hash default to the single
 *                           engine's: big cores less one, at most 4, and 64 MB); resolves
 *                           { engine, session, threads, hash, library, abi, net }. If it is
 *                           running, its search is stopped and its session kept.
 *   stockfishSend({ engine, line })   one UCI command
 *   'stockfishLine' event   { engine, session, lines }: the engine's output lines, at most
 *                           one event per 50 ms an engine (LineBatcher); bestmove, uciok
 *                           and readyok go out at once
 *   'stockfishExit' event   { engine, session, message }: the engine's process ended
 *   stockfishStop({ engine })         stops the engine (and any search)
 *
 * Maia
 *   maiaLoad({ asset } | { url, version }, bytes)
 *                           opens the model: from the app's assets (offline app), or
 *                           from app storage, downloading it first if it is not there
 *                           (lite app); 'maiaProgress' events { progress } while
 *                           downloading. A downloaded model is opened from memory and
 *                           written to app storage after; 'maiaNotSaved' { message } if
 *                           that fails. Resolves { ortVersion, provider, threads,
 *                           downloaded, notSaved (always false now), ms, readMs (reading
 *                           or downloading), openMs }
 *   maiaRun({ tokens, eloSelf, eloOppo })
 *                           tokens: base64 of the 64x12 float32 input (little-endian);
 *                           resolves { logitsMove, logitsValue } as base64 float32, and
 *                           the inference time { ms }
 *   maiaDispose()           cancels a download, closes the model
 *
 * Failures reject with code 'download', 'memory', 'cancelled' or 'other'.
 */
@CapacitorPlugin(name = "ChssEngines")
public class ChssEnginesPlugin extends Plugin {

    private static final String TAG = "chss-engines";
    /** Hash in MB, as asked for the app (setoption can change it). */
    static final int DEFAULT_HASH_MB = 64;
    /** The evaluation engine's hash: its searches are short, and it shares the phone's memory. */
    static final int EVAL_HASH_MB = 32;

    private final Stockfish stockfish = new Stockfish();
    private final ExecutorService stockfishThread = Executors.newSingleThreadExecutor();
    private final LineBatcher mainLines = new LineBatcher((s, lines) -> sendLines("main", s, lines));
    private final LineBatcher evalLines = new LineBatcher((s, lines) -> sendLines("eval", s, lines));
    private RemoteStockfish evalEngine;
    private volatile int evalSession = -1;
    private CpuInfo.Plan plan;

    private final Maia maia = new Maia();
    private final ExecutorService maiaThread = Executors.newSingleThreadExecutor();
    /** Bumped by maiaDispose(): a download or load of an older generation stops. */
    private final AtomicInteger maiaGeneration = new AtomicInteger();

    // ── Stockfish ───────────────────────────────────────────────────────────

    private synchronized CpuInfo.Plan plan() {
        if (plan == null) plan = CpuInfo.plan(getContext());
        return plan;
    }

    @PluginMethod
    public void stockfishInfo(PluginCall call) {
        stockfishThread.execute(() -> {
            CpuInfo.Plan p = plan();
            JSObject threads = new JSObject();
            threads.put("single", p.singleThreads);
            threads.put("main", p.mainThreads);
            threads.put("eval", p.evalThreads);
            JSObject hash = new JSObject();
            hash.put("main", DEFAULT_HASH_MB);
            hash.put("eval", EVAL_HASH_MB);
            JSObject r = new JSObject();
            r.put("twoEngines", p.twoEngines);
            r.put("bigCores", p.bigCores);
            r.put("totalMemoryMb", p.totalMemory >> 20);
            r.put("lowRam", p.lowRam);
            r.put("threads", threads);
            r.put("hash", hash);
            call.resolve(r);
        });
    }

    private static boolean isEval(PluginCall call) {
        return "eval".equals(call.getString("engine", "main"));
    }

    @PluginMethod
    public void stockfishStart(PluginCall call) {
        final boolean eval = isEval(call);
        stockfishThread.execute(() -> {
            try {
                File netDir = stockfishNet();
                CpuInfo.Plan p = plan();
                Integer t = call.getInt("threads");
                Integer h = call.getInt("hash");
                int threads = t != null && t > 0 ? t : p.singleThreads;
                int hash = h != null && h > 0 ? h : eval ? EVAL_HASH_MB : DEFAULT_HASH_MB;
                if (eval) {
                    startEval(call, netDir, threads, hash);
                    return;
                }
                String library = Stockfish.load(CpuInfo.hasDotProduct());
                int session = stockfish.start(netDir, threads, hash, mainLines::add);
                Log.i(TAG, "Stockfish started: " + library + ", " + threads + " threads, " + Build.SUPPORTED_ABIS[0]);
                call.resolve(started("main", session, threads, hash, library));
            } catch (Throwable t) {
                Log.e(TAG, "Stockfish did not start", t);
                call.reject("Stockfish did not start: " + t, "other");
            }
        });
    }

    private void sendLines(String engine, int session, List<String> lines) {
        JSObject e = new JSObject();
        e.put("engine", engine);
        e.put("session", session);
        e.put("lines", new JSArray(lines));
        notifyListeners("stockfishLine", e);
    }

    private JSObject started(String engine, int session, int threads, int hash, String library) {
        JSObject r = new JSObject();
        r.put("engine", engine);
        r.put("session", session);
        r.put("threads", threads);
        r.put("hash", hash);
        r.put("library", library);
        r.put("abi", Build.SUPPORTED_ABIS[0]);
        r.put("net", BuildConfig.STOCKFISH_NET);
        return r;
    }

    private synchronized RemoteStockfish evalEngine() {
        if (evalEngine == null) {
            evalEngine = new RemoteStockfish(getContext(), new RemoteStockfish.Listener() {
                @Override
                public void onLine(int session, String line) {
                    evalLines.add(session, line);
                }

                @Override
                public void onExit(String message) {
                    Log.w(TAG, "evaluation engine: " + message);
                    evalLines.flush();
                    JSObject e = new JSObject();
                    e.put("engine", "eval");
                    e.put("session", evalSession);
                    e.put("message", message);
                    evalSession = -1;
                    notifyListeners("stockfishExit", e);
                }
            });
        }
        return evalEngine;
    }

    private void startEval(PluginCall call, File netDir, int threads, int hash) {
        evalEngine().start(netDir, threads, hash, CpuInfo.hasDotProduct(), new RemoteStockfish.Started() {
            @Override
            public void started(int session, String library) {
                evalSession = session;
                Log.i(TAG, "evaluation engine started: " + library + ", " + threads + " threads, hash " + hash + " MB");
                call.resolve(ChssEnginesPlugin.this.started("eval", session, threads, hash, library));
            }

            @Override
            public void failed(String message) {
                Log.e(TAG, "evaluation engine did not start: " + message);
                call.reject("the evaluation engine did not start: " + message, "other");
            }
        });
    }

    @PluginMethod
    public void stockfishSend(PluginCall call) {
        String line = call.getString("line");
        if (line == null) {
            call.reject("no line", "other");
            return;
        }
        if (isEval(call)) evalEngine().send(line);
        else stockfish.send(line);
        call.resolve();
    }

    @PluginMethod
    public void stockfishStop(PluginCall call) {
        if (isEval(call)) {
            evalEngine().stop();
            evalSession = -1;
            call.resolve();
            return;
        }
        stockfishThread.execute(() -> {
            stockfish.stop();
            call.resolve();
        });
    }

    /**
     * The network file in app storage, copied out of the APK the first time
     * (Stockfish reads it from a file; an asset of the APK is not one).
     * Returns its directory.
     */
    private File stockfishNet() throws IOException {
        File dir = new File(getContext().getNoBackupFilesDir(), "stockfish");
        File net = new File(dir, BuildConfig.STOCKFISH_NET);
        if (net.length() == BuildConfig.STOCKFISH_NET_BYTES) return dir;
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("cannot create " + dir);
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
        File part = new File(dir, BuildConfig.STOCKFISH_NET + ".part");
        long t = System.nanoTime();
        try (InputStream in = getContext().getAssets().open("stockfish/" + BuildConfig.STOCKFISH_NET, AssetManager.ACCESS_STREAMING);
             OutputStream out = new FileOutputStream(part)) {
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
        if (part.length() != BuildConfig.STOCKFISH_NET_BYTES || !part.renameTo(net)) {
            part.delete();
            throw new IOException("could not copy the network file out of the app");
        }
        Log.i(TAG, "network copied to app storage in " + (System.nanoTime() - t) / 1_000_000 + " ms");
        return dir;
    }

    // ── Maia ────────────────────────────────────────────────────────────────

    private static final class Cancelled extends Exception {}

    private static final class DownloadFailed extends IOException {
        DownloadFailed(String m) {
            super(m);
        }
    }

    @PluginMethod
    public void maiaLoad(PluginCall call) {
        final int generation = maiaGeneration.get();
        final String asset = call.getString("asset");
        final String url = call.getString("url");
        final String version = call.getString("version", "");
        final long bytes = call.getData().optLong("bytes", 0L);
        maiaThread.execute(() -> {
            try {
                long t = System.nanoTime();
                int threads = CpuInfo.engineThreads();
                String ortVersion = Maia.ortVersion();
                boolean downloaded = false;
                boolean notSaved = false;
                // Where the time goes: reading or downloading the model, then opening it.
                long readMs = 0;
                long openMs;
                if (asset != null) {
                    ByteBuffer data = readAsset(asset, bytes);
                    readMs = msSince(t);
                    long o = System.nanoTime();
                    maia.open(data, threads);
                    openMs = msSince(o);
                } else if (url != null) {
                    File dir = new File(getContext().getNoBackupFilesDir(), "maia");
                    File model = new File(dir, safeName(version) + ".onnx");
                    if (model.length() != bytes) {
                        ByteBuffer data = download(url, bytes, generation);
                        downloaded = true;
                        readMs = msSince(t);
                        checkGeneration(generation);
                        // Opened from memory at once; written to app storage after, off the way to the first move.
                        long o = System.nanoTime();
                        maia.open(data, threads);
                        openMs = msSince(o);
                        saveLater(dir, model, data);
                    } else {
                        long o = System.nanoTime();
                        maia.open(model.getPath(), threads);
                        openMs = msSince(o);
                    }
                } else {
                    throw new IllegalArgumentException("maiaLoad needs an asset or a url");
                }
                checkGeneration(generation);
                long ms = msSince(t);
                Log.i(TAG, "Maia ready: ONNX Runtime " + ortVersion + ", " + maia.provider() + ", " + threads + " threads, " + ms + " ms ("
                        + (asset != null ? "read " : downloaded ? "downloaded " : "") + (asset != null || downloaded ? readMs + " ms, " : "")
                        + "opened " + openMs + " ms)");
                JSObject r = new JSObject();
                r.put("ortVersion", ortVersion);
                r.put("provider", maia.provider());
                r.put("threads", threads);
                r.put("downloaded", downloaded);
                r.put("notSaved", notSaved);
                r.put("ms", ms);
                r.put("readMs", readMs);
                r.put("openMs", openMs);
                call.resolve(r);
            } catch (Cancelled e) {
                maia.close();
                call.reject("cancelled", "cancelled");
            } catch (Throwable e) {
                maia.close();
                Log.e(TAG, "Maia did not load", e);
                call.reject(String.valueOf(e.getMessage() != null ? e.getMessage() : e), errorKind(e));
            }
        });
    }

    private static long msSince(long t) {
        return (System.nanoTime() - t) / 1_000_000;
    }

    /** Writes downloaded models to app storage one after the other, off the Maia thread. */
    private final ExecutorService maiaSaveThread = Executors.newSingleThreadExecutor();

    /**
     * Keeps a downloaded model in app storage, after it has been opened. If it
     * cannot be written, the model works now and is downloaded again next time;
     * the 'maiaNotSaved' event says so.
     */
    private void saveLater(File dir, File model, ByteBuffer data) {
        maiaSaveThread.execute(() -> {
            long t = System.nanoTime();
            if (save(dir, model, data)) {
                Log.i(TAG, "Maia model saved in " + msSince(t) + " ms");
            } else {
                JSObject e = new JSObject();
                e.put("message", "could not be written to app storage");
                notifyListeners("maiaNotSaved", e);
            }
        });
    }

    @PluginMethod
    public void maiaRun(PluginCall call) {
        final String tokens64 = call.getString("tokens");
        final double eloSelf = call.getData().optDouble("eloSelf", 1500.0);
        final double eloOppo = call.getData().optDouble("eloOppo", 1500.0);
        maiaThread.execute(() -> {
            try {
                if (tokens64 == null) throw new IllegalArgumentException("no tokens");
                FloatBuffer fb = ByteBuffer.wrap(Base64.getDecoder().decode(tokens64)).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();
                float[] tokens = new float[fb.remaining()];
                fb.get(tokens);
                if (tokens.length != 64 * 12) throw new IllegalArgumentException("tokens: " + tokens.length + " floats, expected 768");
                long t = System.nanoTime();
                float[][] out = maia.run(tokens, (float) eloSelf, (float) eloOppo);
                double ms = (System.nanoTime() - t) / 1e6;
                JSObject r = new JSObject();
                r.put("logitsMove", base64(out[0]));
                r.put("logitsValue", base64(out[1]));
                r.put("ms", ms);
                call.resolve(r);
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage() != null ? e.getMessage() : e), errorKind(e));
            }
        });
    }

    @PluginMethod
    public void maiaDispose(PluginCall call) {
        maiaGeneration.incrementAndGet();
        maiaThread.execute(() -> {
            maia.close();
            call.resolve();
        });
    }

    private void checkGeneration(int generation) throws Cancelled {
        if (maiaGeneration.get() != generation) throw new Cancelled();
    }

    /** The offline app: the model as a file of the app (assets/public/maia3/), read into native memory. */
    private ByteBuffer readAsset(String name, long expected) throws IOException {
        try (InputStream in = getContext().getAssets().open(name, AssetManager.ACCESS_STREAMING)) {
            ByteBuffer buf = ByteBuffer.allocateDirect((int) expected);
            byte[] chunk = new byte[1 << 16];
            int n;
            while ((n = in.read(chunk)) > 0) {
                if (n > buf.remaining()) throw new IOException(name + " is larger than " + expected + " bytes");
                buf.put(chunk, 0, n);
            }
            if (buf.hasRemaining()) throw new IOException(name + ": " + buf.position() + " bytes, expected " + expected);
            buf.flip();
            return buf;
        }
    }

    /**
     * The lite app: downloads the model into native memory, with progress
     * events (0..99, at most every 250 ms), and checks its size.
     */
    private ByteBuffer download(String address, long expected, int generation) throws IOException, Cancelled {
        HttpURLConnection c;
        try {
            c = (HttpURLConnection) new URL(address).openConnection();
            c.setConnectTimeout(30_000);
            c.setReadTimeout(60_000);
            c.setUseCaches(false);
            c.connect();
            if (c.getResponseCode() != 200) throw new DownloadFailed("HTTP " + c.getResponseCode() + " for " + address);
        } catch (DownloadFailed e) {
            throw e;
        } catch (IOException e) {
            throw new DownloadFailed("fetch failed: " + e);
        }
        ByteBuffer buf = ByteBuffer.allocateDirect((int) expected);
        progress(0);
        int last = 0;
        long lastAt = 0;
        try (InputStream in = c.getInputStream()) {
            byte[] chunk = new byte[1 << 16];
            int n;
            while ((n = in.read(chunk)) > 0) {
                checkGeneration(generation);
                if (n > buf.remaining()) throw new DownloadFailed("size mismatch: more than " + expected + " bytes");
                buf.put(chunk, 0, n);
                int p = (int) Math.min(99, buf.position() * 100L / expected);
                long now = System.nanoTime();
                if (p > last && now - lastAt >= 250_000_000L) {
                    progress(p);
                    last = p;
                    lastAt = now;
                }
            }
        } catch (DownloadFailed e) {
            throw e;
        } catch (IOException e) {
            throw new DownloadFailed("download broke off: " + e);
        } finally {
            c.disconnect();
        }
        if (buf.hasRemaining()) throw new DownloadFailed("size mismatch: got " + buf.position() + " bytes, expected " + expected);
        progress(100);
        buf.flip();
        return buf;
    }

    private void progress(int p) {
        JSObject e = new JSObject();
        e.put("progress", p);
        notifyListeners("maiaProgress", e);
    }

    /**
     * Keeps the downloaded model in app storage (removed with the app's data,
     * after which it is downloaded again). Other versions are deleted.
     * False if it could not be written: it works now, but is not kept.
     */
    private static boolean save(File dir, File model, ByteBuffer data) {
        try {
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("cannot create " + dir);
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            File part = new File(dir, model.getName() + ".part");
            try (FileOutputStream out = new FileOutputStream(part); FileChannel ch = out.getChannel()) {
                ByteBuffer b = data.duplicate();
                while (b.hasRemaining()) ch.write(b);
                out.getFD().sync();
            }
            if (!part.renameTo(model)) throw new IOException("cannot rename " + part);
            return true;
        } catch (IOException e) {
            Log.w(TAG, "Maia model not saved", e);
            new File(dir, model.getName() + ".part").delete();
            return false;
        }
    }

    private static String safeName(String s) {
        String n = s.replaceAll("[^A-Za-z0-9._-]", "_");
        return n.isEmpty() ? "maia3" : n;
    }

    private static String errorKind(Throwable e) {
        if (e instanceof DownloadFailed) return "download";
        if (e instanceof OutOfMemoryError) return "memory";
        String text = String.valueOf(e.getMessage());
        if (text.matches("(?is).*(out of memory|alloc|bad_alloc).*")) return "memory";
        return "other";
    }

    private static String base64(float[] values) {
        ByteBuffer b = ByteBuffer.allocate(values.length * 4).order(ByteOrder.LITTLE_ENDIAN);
        b.asFloatBuffer().put(values);
        return Base64.getEncoder().encodeToString(b.array());
    }

    @Override
    protected void handleOnDestroy() {
        maiaGeneration.incrementAndGet();
        stockfishThread.execute(stockfish::stop);
        synchronized (this) {
            if (evalEngine != null) evalEngine.stop();
        }
        maiaThread.execute(maia::close);
    }
}
