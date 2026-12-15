package io.github.ruskicoder.chss.engines;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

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

    // The API only, for now: the engines come in the next steps.

    @PluginMethod
    public void stockfishStart(PluginCall call) {
        call.unimplemented("Stockfish is not built into this app yet");
    }

    @PluginMethod
    public void stockfishSend(PluginCall call) {
        call.unimplemented("Stockfish is not built into this app yet");
    }

    @PluginMethod
    public void stockfishStop(PluginCall call) {
        call.resolve();
    }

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
}
