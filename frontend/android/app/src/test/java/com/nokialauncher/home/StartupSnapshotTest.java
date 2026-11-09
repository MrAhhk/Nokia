package com.nokialauncher.home;

import static org.junit.Assert.*;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.Test;

public class StartupSnapshotTest {
    private static final String TIME = "{\"kind\":\"time\",\"font\":\"/static/media/VT323-Regular.1d510e1c.ttf\",\"bold\":false,\"size\":81.9,\"color\":8158738,\"align\":\"center\",\"anchorX\":735,\"top\":756,\"height\":75}";
    private static JsonObject spec(String texts, String battery) {
        return JsonParser.parseString("{\"skin\":\"nokia.black|abc\",\"texts\":[" + texts + "]" + (battery == null ? "" : ",\"battery\":" + battery) + "}").getAsJsonObject();
    }

    @Test public void aValidRequestParsesAndRoundTripsThroughTheStoredMeta() {
        StartupSnapshot.Spec parsed = StartupSnapshot.Spec.parse(spec(TIME, "{\"x\":900,\"y\":36,\"width\":57,\"height\":21,\"color\":197632,\"minPercent\":4}"), 1080, 2400);
        assertEquals("nokia.black|abc", parsed.skin);
        assertEquals(1, parsed.texts.size());
        assertEquals(0xFF7C7E12, parsed.texts.get(0).color);
        assertEquals("center", parsed.texts.get(0).align);
        assertEquals(57f, parsed.battery.width, 0f);
        StartupSnapshot.Spec again = StartupSnapshot.Spec.parse(parsed.toJson(), 1080, 2400);
        assertEquals(parsed.texts.get(0).anchorX, again.texts.get(0).anchorX, 0f);
        assertEquals(parsed.battery.color, again.battery.color);
    }

    @Test public void unsafeOrUnexpectedRequestsAreRejected() {
        String[] bad = {
            TIME.replace("\"time\"", "\"weather\""),
            TIME.replace("/static/media/VT323-Regular.1d510e1c.ttf", "../../etc/passwd"),
            TIME.replace("/static/media/VT323-Regular.1d510e1c.ttf", "/static/media/inter.woff2"),
            TIME.replace("\"center\"", "\"justify\""),
            TIME.replace("\"size\":81.9", "\"size\":0"),
            TIME.replace("\"top\":756", "\"top\":2390"),
            TIME.replace("\"color\":8158738", "\"color\":16777216"),
            TIME.replace("\"color\":8158738", "\"color\":1.5"),
            TIME.replace("\"bold\":false", "\"bold\":\"no\""),
            TIME + "," + TIME,
        };
        for (String texts : bad) assertThrows(texts, IllegalArgumentException.class, () -> StartupSnapshot.Spec.parse(spec(texts, null), 1080, 2400));
        assertThrows(IllegalArgumentException.class, () -> StartupSnapshot.Spec.parse(spec(TIME, "{\"x\":1070,\"y\":0,\"width\":57,\"height\":21,\"color\":0,\"minPercent\":4}"), 1080, 2400));
        JsonObject badSkin = spec(TIME, null); badSkin.addProperty("skin", "has space");
        assertThrows(IllegalArgumentException.class, () -> StartupSnapshot.Spec.parse(badSkin, 1080, 2400));
        assertThrows(IllegalArgumentException.class, () -> StartupSnapshot.Spec.parse(spec(TIME + "," + TIME.replace("time", "date") + "," + TIME.replace("time", "date") + "," + TIME + "," + TIME, null), 1080, 2400));
    }

    @Test public void liveValuesUseThePagesExactFormats() {
        assertEquals("17:19", StartupSnapshot.format("time", StartupSnapshot.at(2026, 10, 9, 17, 19)));
        assertEquals("00:05", StartupSnapshot.format("time", StartupSnapshot.at(2026, 10, 9, 0, 5)));
        assertEquals("Mon, 09 Nov", StartupSnapshot.format("date", StartupSnapshot.at(2026, 10, 9, 17, 19)));
        assertEquals("Sat, 01 Aug", StartupSnapshot.format("date", StartupSnapshot.at(2026, 7, 1, 8, 0)));
        assertThrows(IllegalArgumentException.class, () -> StartupSnapshot.format("battery", StartupSnapshot.at(2026, 0, 1, 0, 0)));
    }

    @Test public void theBatteryFillMatchesThePageRule() {
        StartupSnapshot.Spec parsed = StartupSnapshot.Spec.parse(spec(TIME, "{\"x\":900,\"y\":36,\"width\":50,\"height\":21,\"color\":0,\"minPercent\":4}"), 1080, 2400);
        assertEquals(50f, StartupSnapshot.batteryFill(parsed.battery, 100), 0.001f);
        assertEquals(25f, StartupSnapshot.batteryFill(parsed.battery, 50), 0.001f);
        assertEquals(2f, StartupSnapshot.batteryFill(parsed.battery, 1), 0.001f); // max(4, level)%
        assertEquals(50f, StartupSnapshot.batteryFill(parsed.battery, 150), 0.001f);
    }

    @Test public void theSignatureBindsVersionSizeDensityAndSkin() {
        String sig = StartupSnapshot.signature(25, 1080, 2400, 480, "nokia.black|abc");
        assertEquals("v2|25|1080x2400|480|nokia.black|abc", sig);
        assertNotEquals(sig, StartupSnapshot.signature(26, 1080, 2400, 480, "nokia.black|abc"));
        assertNotEquals(sig, StartupSnapshot.signature(25, 1080, 2340, 480, "nokia.black|abc"));
        assertNotEquals(sig, StartupSnapshot.signature(25, 1080, 2400, 440, "nokia.black|abc"));
        assertNotEquals(sig, StartupSnapshot.signature(25, 1080, 2400, 480, "nokia.red|abc"));
        assertTrue(sig.startsWith(StartupSnapshot.signature(25, 1080, 2400, 480, "")));
    }
}
