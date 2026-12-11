package com.auravr.vio;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.BarcodeFormat;
import org.junit.Test;
import static org.junit.Assert.*;

public class PairingTest {
    private final String key = "ab".repeat(32);
    private final String pin = "45".repeat(32);
    private final String pc = "https://192.0.2.50:8443";
    private final String link = "auravr://connect?server=https%3A%2F%2F192.0.2.50%3A8443&key=" + key + "&pin=" + pin;

    @Test public void decodeBitmapAndUseTheSamePairingAsTheBrowserQr() throws Exception {
        var bitmap = new QRCodeWriter().encode(link, BarcodeFormat.QR_CODE, 360, 360);
        int[] pixels = new int[360 * 360];
        for (int y = 0; y < 360; y++) for (int x = 0; x < 360; x++)
            pixels[y * 360 + x] = bitmap.get(x, y) ? 0xff000000 : 0xffffffff;
        String scanned = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(
            new RGBLuminanceSource(360, 360, pixels)))).getText();
        var pairing = VioConnection.parse(scanned);
        assertEquals(pc, pairing.server());
        assertEquals("Bearer " + key, pairing.infoRequest().header("Authorization"));
        assertEquals(pc + "/#vio=" + key + "." + pin, pairing.viewerUrl());
        assertEquals(pairing.viewerUrl(), VioConnection.parse(pairing.viewerUrl()).viewerUrl());
        assertEquals(pc + "/vio", pairing.request().url().toString());
    }

    @Test public void rejectsIncompleteOrConflictingLinksAndHttpLan() {
        for (String bad : new String[]{pc, link + "&key=" + key, link.replace("https%", "http%"),
            pc + "/other/#vio=" + key + "." + pin, "http://192.0.2.50:8080/", link.replace(pin, "1234")})
            assertThrows(IllegalArgumentException.class, () -> VioConnection.parse(bad));
    }

    @Test public void usbQrAndSavedUsbLinkUseLoopback() {
        for (String url : new String[]{"http://localhost:8080", "http://127.0.0.1:8080/"}) {
            var pairing = VioConnection.parse(url);
            assertFalse(pairing.wireless());
            assertNull(pairing.infoRequest().header("Authorization"));
            assertEquals("http://127.0.0.1:8080/", pairing.viewerUrl());
        }
    }
}
