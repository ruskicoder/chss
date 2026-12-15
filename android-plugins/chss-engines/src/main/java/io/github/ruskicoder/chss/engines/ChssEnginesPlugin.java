package io.github.ruskicoder.chss.engines;

import android.content.res.AssetManager;
import android.os.Build;
import android.util.Log;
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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * CHSS's engines, native in the app: Stockfish 19 (in a thread of the app
 * process) and the Maia-3 model (ONNX Runtime for Android). The web code
 * calls it through src/engine/native.ts.
 *
 * Stockfish
 *   stockfishStart()        starts the engine; resolves { session, threads, hash, library, net }
 *   stockfishSend({ line }) one UCI command
 *   'stockfishLine' event   { session, line }: one per line of engine output
 *   stockfishStop()         stops the engine (and any search)
 *
 * Maia
 *   maiaLoad({ asset } | { url, version }, bytes)
 *                           opens the model: from the app's assets (offline app), or
 *                           from app storage, downloading it first if it is not there
 *                           (lite app); 'maiaProgress' events { progress } while
 *                           downloading. Resolves { ortVersion, provider, threads,
 *                           downloaded, notSaved, ms }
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

    private final Stockfish stockfish = new Stockfish();
    private final ExecutorService stockfishThread = Executors.newSingleThreadExecutor();

    // ── Stockfish ───────────────────────────────────────────────────────────

    @PluginMethod
    public void stockfishStart(PluginCall call) {
        stockfishThread.execute(() -> {
            try {
                File netDir = stockfishNet();
                String library = Stockfish.load(CpuInfo.hasDotProduct());
                int threads = CpuInfo.engineThreads();
                int session = stockfish.start(netDir, threads, DEFAULT_HASH_MB, (s, line) -> {
                    JSObject e = new JSObject();
                    e.put("session", s);
                    e.put("line", line);
                    notifyListeners("stockfishLine", e);
                });
                Log.i(TAG, "Stockfish started: " + library + ", " + threads + " threads, " + Build.SUPPORTED_ABIS[0]);
                JSObject r = new JSObject();
                r.put("session", session);
                r.put("threads", threads);
                r.put("hash", DEFAULT_HASH_MB);
                r.put("library", library);
                r.put("abi", Build.SUPPORTED_ABIS[0]);
                r.put("net", BuildConfig.STOCKFISH_NET);
                call.resolve(r);
            } catch (Throwable t) {
                Log.e(TAG, "Stockfish did not start", t);
                call.reject("Stockfish did not start: " + t, "other");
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
        stockfish.send(line);
        call.resolve();
    }

    @PluginMethod
    public void stockfishStop(PluginCall call) {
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
    // ONNX Runtime comes in the next step.

    @PluginMethod
    public void maiaLoad(PluginCall call) {
        call.unimplemented("Maia is not built into this app yet");
    }

    @PluginMethod
    public void maiaRun(PluginCall call) {
        call.unimplemented("Maia is not built into this app yet");
    }

    @PluginMethod
    public void maiaDispose(PluginCall call) {
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        stockfishThread.execute(stockfish::stop);
    }
}
