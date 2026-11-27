package com.nokialauncher.dumbmode;

import org.junit.Test;
import java.util.Calendar;
import java.util.TimeZone;
import static org.junit.Assert.*;

public class DumbModeScheduleTest {
    @Test
    public void sameDayWorkScheduleMatchesStartInclusiveEndExclusive() {
        // Work: 9:00 AM (540) to 5:00 PM (1020)
        assertFalse(DumbModeSchedule.isInWindow(8 * 60 + 59, DumbModeSchedule.WORK_START, DumbModeSchedule.WORK_END));
        assertTrue(DumbModeSchedule.isInWindow(9 * 60, DumbModeSchedule.WORK_START, DumbModeSchedule.WORK_END));
        assertTrue(DumbModeSchedule.isInWindow(16 * 60 + 59, DumbModeSchedule.WORK_START, DumbModeSchedule.WORK_END));
        assertFalse(DumbModeSchedule.isInWindow(17 * 60, DumbModeSchedule.WORK_START, DumbModeSchedule.WORK_END));
    }

    @Test
    public void overnightNightScheduleWrapsAcrossMidnightCleanly() {
        // Night: 10:00 PM (1320) to 7:00 AM (420)
        assertFalse(DumbModeSchedule.isInWindow(21 * 60 + 59, DumbModeSchedule.NIGHT_START, DumbModeSchedule.NIGHT_END));
        assertTrue(DumbModeSchedule.isInWindow(22 * 60, DumbModeSchedule.NIGHT_START, DumbModeSchedule.NIGHT_END));
        assertTrue(DumbModeSchedule.isInWindow(2 * 60 + 15, DumbModeSchedule.NIGHT_START, DumbModeSchedule.NIGHT_END));
        assertTrue(DumbModeSchedule.isInWindow(6 * 60 + 59, DumbModeSchedule.NIGHT_START, DumbModeSchedule.NIGHT_END));
        assertFalse(DumbModeSchedule.isInWindow(7 * 60, DumbModeSchedule.NIGHT_START, DumbModeSchedule.NIGHT_END));
    }

    @Test
    public void overnightWindowKeyStaysStableAfterMidnight() {
        DumbModeSchedule night = DumbModeSchedule.defaults().withConfig(true, DumbModeSchedule.PRESET_NIGHT, 0, 0);
        Calendar beforeMidnight = Calendar.getInstance(TimeZone.getTimeZone("America/New_York"));
        beforeMidnight.set(2026, Calendar.NOVEMBER, 27, 23, 15, 0);
        Calendar afterMidnight = (Calendar) beforeMidnight.clone();
        afterMidnight.set(2026, Calendar.NOVEMBER, 28, 1, 30, 0);

        assertEquals("2026-11-27:1320-420", night.windowKey(beforeMidnight));
        assertEquals("2026-11-27:1320-420", night.windowKey(afterMidnight));
    }

    @Test
    public void nextBoundaryDelayTargetsEndWhenInWindowAndStartWhenOutside() {
        DumbModeSchedule work = DumbModeSchedule.defaults().withConfig(true, DumbModeSchedule.PRESET_WORK, 0, 0);
        Calendar morning = Calendar.getInstance(TimeZone.getTimeZone("America/New_York"));
        morning.set(2026, Calendar.NOVEMBER, 27, 8, 30, 0);
        morning.set(Calendar.MILLISECOND, 0);
        long delayToStart = work.nextBoundaryDelayMs(morning);
        assertTrue(delayToStart >= 30 * 60_000L && delayToStart <= 31 * 60_000L);

        Calendar afternoon = (Calendar) morning.clone();
        afternoon.set(Calendar.HOUR_OF_DAY, 16);
        afternoon.set(Calendar.MINUTE, 45);
        long delayToEnd = work.nextBoundaryDelayMs(afternoon);
        assertTrue(delayToEnd >= 15 * 60_000L && delayToEnd <= 16 * 60_000L);
    }
}
