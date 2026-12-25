package sunshine.mobile;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.ReaderException;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.Collections;

final class PairingFrame {
    private final QRCodeReader reader = new QRCodeReader();
    private byte[] rotated;

    String decode(byte[] frame, int stride, int width, int height) {
        if (width < 1 || height < 1 || stride < width || frame.length < (long) stride * height) {
            return null;
        }
        String result = read(frame, stride, width, height);
        if (result != null) return result;

        // A dense invite can defeat the horizontal finder scan at a specific
        // angle. Try the other axis without copying camera row padding.
        if (rotated == null || rotated.length != width * height) rotated = new byte[width * height];
        for (int x = 0; x < width; ++x) {
            for (int y = 0; y < height; ++y) {
                rotated[x * height + height - 1 - y] = frame[y * stride + x];
            }
        }
        return read(rotated, height, height, width);
    }

    private String read(byte[] frame, int stride, int width, int height) {
        PlanarYUVLuminanceSource pixels = new PlanarYUVLuminanceSource(
            frame, stride, height, 0, 0, width, height, false);
        try {
            return reader.decode(new BinaryBitmap(new HybridBinarizer(pixels)),
                Collections.singletonMap(DecodeHintType.TRY_HARDER, Boolean.TRUE)).getText();
        } catch (ReaderException unreadable) {
            return null;
        } finally {
            reader.reset();
        }
    }
}
