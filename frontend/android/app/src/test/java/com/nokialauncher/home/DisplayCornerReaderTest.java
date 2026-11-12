package com.nokialauncher.home;

import org.junit.Test;
import static org.junit.Assert.*;

public class DisplayCornerReaderTest {
    @Test public void parsesMeasuredUniformOemGeometryWithoutModelGuess() {
        assertArrayEquals(new int[]{102,102,102,102},DisplayCornerReader.parseOem("102,102,102,102\n"));
        assertArrayEquals(new int[]{0,0,0,0},DisplayCornerReader.parseOem("0,0,0,0"));
    }
    @Test public void rejectsUnknownOrderingMalformedAndExcessiveGeometry() {
        for(String input:new String[]{"102,103,104,105","102","1,1,1,1,1","-1,-1,-1,-1","9999,9999,9999,9999","NaN,NaN,NaN,NaN","","1;1;1;1"})
            assertNull(input,DisplayCornerReader.parseOem(input));
    }
}
