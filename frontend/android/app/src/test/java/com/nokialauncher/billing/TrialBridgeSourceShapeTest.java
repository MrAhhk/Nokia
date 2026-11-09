package com.nokialauncher.billing;

import static org.junit.Assert.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

/**
 * The plugin cannot run on the JVM; these assertions pin the settle-exactly-once shape of the trial bridge.
 * Every check is a pure function of a (whitespace-normalised) source string, so the negative tests can feed
 * mutated copies and prove each check fails when the code it guards is removed.
 */
public class TrialBridgeSourceShapeTest {
    private static final String[] COMMANDS = {"public void trialStart("};
    private static final String TOKEN = "if (!trialPendingCalls.remove(call)) return;";

    private static String source() throws Exception {
        Path path = Paths.get("src/main/java/com/nokialauncher", "LauncherAppsPlugin.java");
        if (!Files.exists(path)) path = Paths.get("app/src/main/java/com/nokialauncher", "LauncherAppsPlugin.java");
        return normalize(new String(Files.readAllBytes(path), StandardCharsets.UTF_8));
    }

    private static String normalize(String text) { return text.replaceAll("\\s+", " "); }

    /** Index just past the delimiter that closes the one opened at {@code open}; -1 if unbalanced. String literals are skipped. */
    private static int matchClose(String s, int open, char openCh, char closeCh) {
        int depth = 0;
        for (int i = open; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"') {
                for (i++; i < s.length() && s.charAt(i) != '"'; i++) if (s.charAt(i) == '\\') i++;
                continue;
            }
            if (c == openCh) depth++;
            else if (c == closeCh && --depth == 0) return i + 1;
        }
        return -1;
    }

    /** Text of the method found by signature, from the signature through its matching closing brace; null if absent. */
    private static String body(String src, String signature) {
        int start = src.indexOf(signature);
        if (start < 0) return null;
        int open = src.indexOf('{', start);
        if (open < 0) return null;
        int end = matchClose(src, open, '{', '}');
        return end < 0 ? null : src.substring(start, end);
    }

    /** Text of the enclosing for-statement whose header contains {@code headerPart}, including its body; null if absent. */
    private static String loopOver(String src, String headerPart) {
        int at = src.indexOf(headerPart);
        if (at < 0) return null;
        int start = src.lastIndexOf("for (", at);
        if (start < 0) return null;
        int headerEnd = matchClose(src, start + 4, '(', ')');
        if (headerEnd < 0 || headerEnd < at) return null;
        int next = headerEnd;
        while (next < src.length() && src.charAt(next) == ' ') next++;
        int end = next < src.length() && src.charAt(next) == '{' ? matchClose(src, next, '{', '}') : src.indexOf(';', headerEnd) + 1;
        return end <= 0 ? null : src.substring(start, end);
    }

    private static int firstIndex(String text, String... needles) {
        int best = -1;
        for (String needle : needles) {
            int i = text.indexOf(needle);
            if (i >= 0 && (best < 0 || i < best)) best = i;
        }
        return best;
    }

    // ---- pure checks: each returns a list of violations, empty when the shape holds ----

    static List<String> settleViolations(String src) {
        List<String> out = new ArrayList<>();
        String settle = body(src, "private void settleTrialCallOnMain(");
        if (settle == null) { out.add("settleTrialCallOnMain missing"); return out; }
        int post = settle.indexOf("packageHandler.post(");
        if (post < 0) { out.add("settle path does not post to packageHandler"); return out; }
        int end = matchClose(settle, settle.indexOf('(', post), '(', ')');
        String posted = end < 0 ? settle.substring(post) : settle.substring(post, end);
        int token = posted.indexOf(TOKEN);
        if (token < 0) { out.add("posted runnable lacks the exactly-once token as an if-return condition"); return out; }
        int first = firstIndex(posted, "retireRevokedResources(", "call.resolve(", "call.reject(", "settle.run(");
        if (first >= 0 && first < token) out.add("token does not precede settlement inside the posted runnable");
        return out;
    }

    static List<String> destroyViolations(String src) {
        List<String> out = new ArrayList<>();
        String destroy = body(src, "protected void handleOnDestroy()");
        if (destroy == null) { out.add("handleOnDestroy missing"); return out; }
        String loop = loopOver(destroy, ": trialPendingCalls)");
        if (loop == null) out.add("handleOnDestroy has no loop over trialPendingCalls");
        else if (!loop.contains("reject(\"plugin_destroyed\")")) out.add("trial loop does not reject plugin_destroyed");
        if (!destroy.contains("trialPendingCalls.clear()")) out.add("trialPendingCalls is not cleared");
        return out;
    }

    static List<String> commandViolations(String src) {
        List<String> out = new ArrayList<>();
        for (String name : COMMANDS) {
            String command = body(src, name);
            if (command == null) { out.add(name + " missing"); continue; }
            if (!command.contains("startTrialCall(call,")) out.add(name + " does not route through startTrialCall(call,");
            if (command.contains("retireRevokedResources(")) out.add(name + " retires resources off the main settle path");
        }
        for (String name : COMMANDS) {
            String command = body(src, name);
            if (command == null) continue;
            if (!command.contains("runtime::snapshot")) out.add(name + " does not read the snapshot lazily via runtime::snapshot");
            if (command.contains("runtime.snapshot()")) out.add(name + " reads runtime.snapshot() eagerly");
        }
        String finish = body(src, "private void finishTrialCall(");
        if (finish == null || !finish.contains("settleTrialCallOnMain(call,") || !finish.contains("retireRevokedResources("))
            out.add("finishTrialCall must retire resources inside settleTrialCallOnMain");
        return out;
    }

    private static List<String> all(String src) {
        List<String> out = new ArrayList<>();
        out.addAll(settleViolations(src));
        out.addAll(destroyViolations(src));
        out.addAll(commandViolations(src));
        return out;
    }

    private static String mutate(String src, String from, String to) {
        assertTrue("mutation target not found: " + from, src.contains(from));
        return src.replace(from, to);
    }

    // ---- the real source ----

    @Test public void theSettleRunnableConsumesTheExactlyOnceTokenOnTheMainHandler() throws Exception {
        assertEquals(new ArrayList<String>(), settleViolations(source()));
    }

    @Test public void destroyRejectsEveryStillPendingTrialCallInTheTrialLoop() throws Exception {
        assertEquals(new ArrayList<String>(), destroyViolations(source()));
    }

    @Test public void theCommandBodiesRouteThroughStartTrialCallAndNeverRetireResources() throws Exception {
        assertEquals(new ArrayList<String>(), commandViolations(source()));
    }

    // ---- mutation checks: the checks must notice each removal ----

    @Test public void aBareRemoveStatementDoesNotSatisfyTheToken() throws Exception {
        String mutated = mutate(source(), TOKEN, "trialPendingCalls.remove(call);");
        assertFalse(settleViolations(mutated).isEmpty());
    }

    @Test public void tokenMovedAfterSettlementIsDetected() throws Exception {
        String mutated = mutate(source(), TOKEN + " try { settle.run(); }", "try { settle.run(); } " + TOKEN);
        assertFalse(settleViolations(mutated).isEmpty());
    }

    @Test public void removingThePostToTheMainHandlerIsDetected() throws Exception {
        String mutated = mutate(source(), "packageHandler.post(", "inlineRun(");
        assertFalse(settleViolations(mutated).isEmpty());
    }

    @Test public void removingTheTrialLoopRejectIsDetectedEvenThoughThePaidLoopStillRejects() throws Exception {
        String mutated = mutate(source(), "pendingTrial.reject(\"plugin_destroyed\")", "pendingTrial.hashCode()");
        assertTrue(mutated.contains("pending.reject(\"plugin_destroyed\")"));
        assertFalse(destroyViolations(mutated).isEmpty());
    }

    @Test public void anEagerSnapshotReadIsDetected() throws Exception {
        String mutated = mutate(source(), "finishTrialCall(call, runtime::snapshot)", "finishTrialCall(call, runtime.snapshot())");
        assertFalse(commandViolations(mutated).isEmpty());
    }

    @Test public void bypassingStartTrialCallIsDetected() throws Exception {
        String mutated = mutate(source(), "startTrialCall(call, () -> trial.start(", "trial.start(");
        assertFalse(commandViolations(mutated).isEmpty());
    }

    @Test public void retiringResourcesInACommandBodyIsDetected() throws Exception {
        String mutated = mutate(source(), "com.nokialauncher.billing.TrialController trial = runtime.trial();", "retireRevokedResources(null); com.nokialauncher.billing.TrialController trial = runtime.trial();");
        assertFalse(commandViolations(mutated).isEmpty());
    }
}
