package sunshine.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import com.longbridge.nsh.NshHostReply;
import com.longbridge.nsh.NshView;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final int SCAN = 1;
    private NshView app;
    private NshHostReply scanner;
    private Intent pendingScan;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        window.setStatusBarColor(0);
        window.setNavigationBarColor(0);
        app = new NshView(this);
        app.setLimits(256, 2048, 30000, 15000, 50000);
        app.handle("scanPairingCode", this::startScanner);
        setContentView(app);
        if (state == null) openLink(getIntent());
        app.loadAssetBundle("nsh");
    }

    private void openLink(Intent intent) {
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null
                && ("sunshine".equals(intent.getData().getScheme())
                    || "orca".equals(intent.getData().getScheme()))
                && "pair".equals(intent.getData().getHost())) {
            // Native.load in the 0.6.1 AAR reads only the id from app.json and
            // drops URL_SCHEME events. Host events also queue before first load.
            app.send("pairingLink", intent.getData().toString());
            setIntent(new Intent());
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openLink(intent);
    }

    private void startScanner(Object data, NshHostReply reply) {
        if (scanner != null) {
            reply.reject("Scanner already open");
            return;
        }
        scanner = reply;
        Intent scan = new Intent(this, ScanActivity.class);
        if (data instanceof Map) {
            Map<?, ?> labels = (Map<?, ?>) data;
            for (String key : new String[]{"title", "cancel"}) {
                if (labels.get(key) instanceof String) scan.putExtra(key, (String) labels.get(key));
            }
        }
        pendingScan = scan;
        try {
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                launchScanner();
            } else {
                requestPermissions(new String[]{Manifest.permission.CAMERA}, SCAN);
            }
        } catch (RuntimeException unavailable) {
            failScan();
        }
    }

    private void launchScanner() {
        try {
            startActivityForResult(pendingScan, SCAN);
            pendingScan = null;
        } catch (RuntimeException unavailable) {
            failScan();
        }
    }

    private void failScan() {
        NshHostReply reply = scanner;
        scanner = null;
        pendingScan = null;
        if (reply != null) reply.reject("Camera unavailable");
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] names, int[] grants) {
        super.onRequestPermissionsResult(request, names, grants);
        if (request != SCAN || pendingScan == null) return;
        if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) launchScanner();
        else failScan();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != SCAN || scanner == null) return;
        NshHostReply reply = scanner;
        scanner = null;
        if (result == RESULT_OK && data != null) reply.resolve(data.getStringExtra("code"));
        else if (result == RESULT_CANCELED) reply.resolve(null);
        else reply.reject("Camera unavailable");
    }

    @Override
    public void onBackPressed() {
        if (!app.handleBack()) super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        scanner = null;
        pendingScan = null;
        app.destroy();
        super.onDestroy();
    }
}
