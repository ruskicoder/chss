package io.github.ruskicoder.chss;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;
import io.github.ruskicoder.chss.engines.ChssEnginesPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // CHSS's native engines (android-plugins/chss-engines): a plugin of this
        // app, not an npm package, so it is registered here, before the bridge starts.
        registerPlugin(ChssEnginesPlugin.class);
        super.onCreate(savedInstanceState);
        // Transparent system bars with light icons over the app's dark background
        // (the window background, @color/chss_background), whatever the system theme.
        EdgeToEdge.enable(this, SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));
    }
}
