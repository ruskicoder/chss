# CHSS engines (android-plugins/chss-engines), kept in the app when R8 shrinks it.
# The JNI functions of libchss_stockfish*.so are found by class and method name.
-keep class io.github.ruskicoder.chss.engines.Stockfish {
    native <methods>;
}
# ONNX Runtime's JNI code looks up its Java classes, fields and methods by name.
-keep class ai.onnxruntime.** { *; }
