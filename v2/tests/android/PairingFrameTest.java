package sunshine.mobile;

import java.io.DataInputStream;
import java.util.Arrays;

public final class PairingFrameTest {
    public static void main(String[] args) throws Exception {
        PairingFrame scanner = new PairingFrame();
        DataInputStream input = new DataInputStream(System.in);
        int size = input.readInt();
        byte[] modules = input.readNBytes(size * size);
        int scale = 5;
        int side = (size + 8) * scale;
        int stride = side + 13;
        byte[] frame = new byte[stride * side];
        Arrays.fill(frame, (byte) 245);
        if (scanner.decode(frame, stride, side, side) != null) throw new AssertionError("Blank frame");
        if (scanner.decode(new byte[8], stride, side, side) != null) throw new AssertionError("Short frame");
        for (int turn = 0; turn < 4; ++turn) {
            for (int y = 0; y < side; ++y) {
                for (int x = 0; x < side; ++x) {
                    int row = y / scale - 4;
                    int col = x / scale - 4;
                    for (int i = 0; i < turn; ++i) {
                        int next = size - 1 - row;
                        row = col;
                        col = next;
                    }
                    boolean dark = row >= 0 && row < size && col >= 0 && col < size
                        && modules[row * size + col] != 0;
                    frame[y * stride + x] = (byte) (dark ? 16 : 235);
                }
            }
            if (!args[0].equals(scanner.decode(frame, stride, side, side))) {
                throw new AssertionError("Failed rotation " + turn);
            }
        }
        System.out.println("PASS Android scanner reads desktop QR at all four rotations");
    }
}
