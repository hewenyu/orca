package sunshine.mobile;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.ImageFormat;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Size;
import android.view.Gravity;
import android.view.Surface;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.Comparator;

public final class ScanActivity extends Activity implements SurfaceHolder.Callback {
    private final HandlerThread frames = new HandlerThread("pairing-code");
    private final PairingFrame decoder = new PairingFrame();
    private CameraDevice camera;
    private ImageReader reader;
    private SurfaceView preview;
    private boolean resumed;
    private int generation;
    private long nextScan;
    private byte[] buffer;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        frames.start();
        FrameLayout content = new FrameLayout(this);
        content.setBackgroundColor(Color.BLACK);
        content.setFitsSystemWindows(true);
        preview = new SurfaceView(this);
        preview.getHolder().addCallback(this);
        content.addView(preview, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
        TextView heading = new TextView(this);
        heading.setText(getIntent().getStringExtra("title"));
        heading.setTextSize(18);
        heading.setPadding(24, 56, 24, 36);
        heading.setGravity(Gravity.CENTER);
        heading.setBackgroundColor(0x99000000);
        content.addView(heading, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        Button cancel = new Button(this);
        cancel.setText(getIntent().getStringExtra("cancel"));
        cancel.setOnClickListener(view -> finish());
        FrameLayout.LayoutParams position = new FrameLayout.LayoutParams(-2, -2,
            Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        position.bottomMargin = Math.round(32 * getResources().getDisplayMetrics().density);
        content.addView(cancel, position);
        setContentView(content);
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) unavailable();
    }

    @Override protected void onResume() { super.onResume(); resumed = true; start(); }
    @Override protected void onPause() { resumed = false; stop(); super.onPause(); }
    @Override protected void onDestroy() { frames.quitSafely(); super.onDestroy(); }
    @Override public void surfaceCreated(SurfaceHolder holder) { start(); }
    @Override public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {}
    @Override public void surfaceDestroyed(SurfaceHolder holder) { stop(); }

    private void unavailable() {
        if (isFinishing()) return;
        setResult(RESULT_FIRST_USER);
        finish();
    }

    private void stop() {
        generation++;
        if (camera != null) {
            camera.close();
            camera = null;
        }
        ImageReader previous = reader;
        reader = null;
        if (previous != null) new Handler(frames.getLooper()).post(previous::close);
    }

    @SuppressLint("MissingPermission")
    private void start() {
        if (!resumed || reader != null || isFinishing()
                || !preview.getHolder().getSurface().isValid()) return;
        CameraManager service = getSystemService(CameraManager.class);
        try {
            for (String id : service.getCameraIdList()) {
                CameraCharacteristics c = service.getCameraCharacteristics(id);
                if (!Integer.valueOf(CameraCharacteristics.LENS_FACING_BACK).equals(
                        c.get(CameraCharacteristics.LENS_FACING))) continue;
                StreamConfigurationMap outputs = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
                if (outputs == null) continue;
                Size[] options = outputs.getOutputSizes(ImageFormat.YUV_420_888);
                Size[] previews = outputs.getOutputSizes(SurfaceHolder.class);
                if (options == null || previews == null) continue;
                Size size = Arrays.stream(options)
                    .filter(dim -> dim.getWidth() <= 1280 && dim.getHeight() <= 960
                        && Arrays.asList(previews).contains(dim))
                    .max(Comparator.comparingInt(dim -> dim.getWidth() * dim.getHeight()))
                    .orElse(null);
                if (size == null) continue;
                preview.getHolder().setFixedSize(size.getWidth(), size.getHeight());
                int width = preview.getWidth();
                if (width > 0) {
                    FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) preview.getLayoutParams();
                    params.height = width * size.getWidth() / size.getHeight();
                    preview.setLayoutParams(params);
                }
                reader = ImageReader.newInstance(size.getWidth(), size.getHeight(), ImageFormat.YUV_420_888, 2);
                reader.setOnImageAvailableListener(this::scan, new Handler(frames.getLooper()));
                open(service, id, generation);
                return;
            }
        } catch (CameraAccessException | RuntimeException error) {
            unavailable();
            return;
        }
        unavailable();
    }

    @SuppressLint("MissingPermission")
    private void open(CameraManager service, String id, int epoch) throws CameraAccessException {
        service.openCamera(id, new CameraDevice.StateCallback() {
            @Override public void onOpened(CameraDevice device) {
                if (epoch != generation || isFinishing()) {
                    device.close();
                    return;
                }
                camera = device;
                stream(device, epoch);
            }
            @Override public void onDisconnected(CameraDevice device) {
                device.close();
                if (epoch == generation) unavailable();
            }
            @Override public void onError(CameraDevice device, int code) { onDisconnected(device); }
        }, null);
    }

    private void stream(CameraDevice device, int epoch) {
        Surface screen = preview.getHolder().getSurface();
        Surface frames = reader.getSurface();
        try {
            CaptureRequest.Builder builder = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            builder.addTarget(screen);
            builder.addTarget(frames);
            device.createCaptureSession(Arrays.asList(screen, frames), new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession session) {
                    if (epoch != generation) {
                        session.close();
                        return;
                    }
                    try {
                        session.setRepeatingRequest(builder.build(), null, null);
                    } catch (CameraAccessException | RuntimeException error) {
                        unavailable();
                    }
                }
                @Override public void onConfigureFailed(CameraCaptureSession session) {
                    if (epoch == generation) unavailable();
                }
            }, null);
        } catch (CameraAccessException | RuntimeException error) {
            unavailable();
        }
    }

    private void scan(ImageReader source) {
        try (Image image = source.acquireLatestImage()) {
            long now = android.os.SystemClock.elapsedRealtime();
            if (image == null || now < nextScan) return;
            nextScan = now + 130;
            Image.Plane y = image.getPlanes()[0];
            if (y.getPixelStride() != 1) return;
            int length = y.getRowStride() * image.getHeight();
            ByteBuffer bytes = y.getBuffer();
            if (buffer == null || buffer.length != length) buffer = new byte[length];
            bytes.get(buffer, 0, Math.min(length, bytes.remaining()));
            String code = decoder.decode(buffer, y.getRowStride(), image.getWidth(), image.getHeight());
            if (code == null) return;
            runOnUiThread(() -> {
                if (source != reader || isFinishing()) return;
                setResult(RESULT_OK, new Intent().putExtra("code", code));
                finish();
            });
        } catch (IllegalStateException stopped) {
            // An image may already be queued when the camera leaves the foreground.
        }
    }
}
