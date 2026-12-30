package com.auravr.vio;

import java.lang.reflect.Proxy;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import okhttp3.WebSocket;
import okio.ByteString;
import org.junit.Test;
import static org.junit.Assert.*;

public class ArIntegrationTest {
    @Test public void selectsOnlyAvailableProvidersAndRespectsExplicitChoice() {
        assertTrue(TrackerPreference.chooseAr(true,false,""));
        assertFalse(TrackerPreference.chooseAr(true,true,""));
        assertFalse(TrackerPreference.chooseAr(false,false,"arcore"));
        assertTrue(TrackerPreference.chooseAr(true,true,"arcore"));
        assertFalse(TrackerPreference.chooseAr(true,false,"openvins"));
    }

    @Test public void sameCaptureTimeForCameraAndHandsAndNoPoseOnLoss() {
        var packets = new ArrayList<ByteBuffer>();
        WebSocket sink = (WebSocket) Proxy.newProxyInstance(WebSocket.class.getClassLoader(),
            new Class<?>[]{WebSocket.class}, (socket, method, args) -> {
                if (method.getName().equals("queueSize")) return 0L;
                if (!method.getName().equals("send")) throw new AssertionError();
                packets.add(((ByteString)args[0]).asByteBuffer().order(ByteOrder.LITTLE_ENDIAN));
                return true;
            });
        long t = 5_123_987_000L;
        double[] camera = {.3, -.12, -.8, 0,0,0,1};
        float[] mount = VioPackets.mount(4,2,8,0,0,0);
        VioPackets.pose(sink,1,t,t+21_000_000,camera,mount);
        VioPackets.frame(sink,t,.9f,new byte[]{1,2},false);
        ByteBuffer pose = packets.get(0), frame = packets.get(1);
        assertEquals(72, pose.remaining());
        assertEquals(0x12, pose.get(0));
        assertEquals(21000, pose.getInt(4));
        assertEquals(0x14, frame.get(0));
        assertEquals(5123.987,pose.getDouble(8),1e-6);
        assertEquals(pose.getDouble(8),frame.getDouble(8),0);
        for (int i=0;i<7;i++) assertEquals(camera[i],pose.getFloat(16+i*4),1e-6);
        assertEquals(.08,pose.getFloat(52),1e-6);
        VioPackets.pose(sink,0,t+33_000_000,t+44_000_000,null,mount);
        VioPackets.frame(sink,t+33_000_000,.9f,new byte[]{1,2},true);
        assertEquals(0,packets.get(2).get(1));
        assertEquals(0,packets.get(2).getFloat(16),0);
        assertEquals(1,packets.get(3).get(1));
    }
}
