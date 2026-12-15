package io.github.ruskicoder.chss.engines;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtLoggingLevel;
import ai.onnxruntime.OrtSession;
import java.nio.ByteBuffer;
import java.nio.FloatBuffer;
import java.util.HashMap;
import java.util.Map;

/**
 * The Maia-3 model on ONNX Runtime for Android, with the XNNPACK execution
 * provider. The same inputs and outputs as public/maia-worker.js: tokens
 * [1, 64, 12], elo_self [1], elo_oppo [1] in; logits_move [1, 4352] and
 * logits_value [1, 3] out. One session; calls must not overlap (the plugin
 * runs them on one thread).
 */
final class Maia {

    static final String PROVIDER_XNNPACK = "XNNPACK";
    static final String PROVIDER_CPU = "CPU";

    private OrtEnvironment env;
    private OrtSession session;
    private String provider = "";
    private int threads;

    /** ONNX Runtime's version (loads its library). */
    static String ortVersion() {
        return OrtEnvironment.getEnvironment().getVersion();
    }

    /** Opens the model from a file of the app. */
    void open(String path, int threads) throws OrtException {
        OrtSession.SessionOptions so = options(threads);
        session = env.createSession(path, so);
    }

    /** Opens the model from bytes in a direct buffer. */
    void open(ByteBuffer model, int threads) throws OrtException {
        OrtSession.SessionOptions so = options(threads);
        session = env.createSession(model, so);
    }

    private OrtSession.SessionOptions options(int n) throws OrtException {
        close();
        env = OrtEnvironment.getEnvironment(OrtLoggingLevel.ORT_LOGGING_LEVEL_WARNING, "chss");
        // CHSS sends nothing anywhere (the AndroidManifest also drops ONNX Runtime's telemetry provider).
        try {
            env.setTelemetry(false);
        } catch (OrtException | RuntimeException e) {
            // Not built with telemetry.
        }
        OrtSession.SessionOptions so = new OrtSession.SessionOptions();
        // 'basic', as in the web worker: on Maia's tests it gave exactly the
        // unoptimised model's outputs.
        so.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.BASIC_OPT);
        // XNNPACK runs its own thread pool: ONNX Runtime's own intra-op pool is
        // one thread, without spinning, as the XNNPACK provider's notes advise.
        so.setIntraOpNumThreads(1);
        so.addConfigEntry("session.intra_op.allow_spinning", "0");
        Map<String, String> xnnpack = new HashMap<>();
        xnnpack.put("intra_op_num_threads", String.valueOf(n));
        try {
            so.addXnnpack(xnnpack);
            provider = PROVIDER_XNNPACK;
        } catch (OrtException e) {
            so.setIntraOpNumThreads(n);
            provider = PROVIDER_CPU;
        }
        threads = n;
        return so;
    }

    boolean isOpen() {
        return session != null;
    }

    String provider() {
        return provider;
    }

    int threads() {
        return threads;
    }

    /** Runs one position; returns {logitsMove, logitsValue}. */
    float[][] run(float[] tokens, float eloSelf, float eloOppo) throws OrtException {
        if (session == null) throw new IllegalStateException("Model not loaded");
        Map<String, OnnxTensor> feeds = new HashMap<>();
        try {
            feeds.put("tokens", OnnxTensor.createTensor(env, FloatBuffer.wrap(tokens), new long[] {1, 64, 12}));
            feeds.put("elo_self", OnnxTensor.createTensor(env, FloatBuffer.wrap(new float[] {eloSelf}), new long[] {1}));
            feeds.put("elo_oppo", OnnxTensor.createTensor(env, FloatBuffer.wrap(new float[] {eloOppo}), new long[] {1}));
            try (OrtSession.Result result = session.run(feeds)) {
                return new float[][] {floats(result, "logits_move"), floats(result, "logits_value")};
            }
        } finally {
            for (OnnxTensor t : feeds.values()) t.close();
        }
    }

    private static float[] floats(OrtSession.Result result, String name) {
        OnnxTensor t = (OnnxTensor) result.get(name).orElseThrow(() -> new IllegalStateException("no output " + name));
        FloatBuffer b = t.getFloatBuffer();
        float[] out = new float[b.remaining()];
        b.get(out);
        return out;
    }

    void close() {
        if (session != null) {
            try {
                session.close();
            } catch (OrtException e) {
                // Released anyway.
            }
            session = null;
        }
    }
}
