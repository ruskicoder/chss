package io.github.ruskicoder.chss.engines;

import android.app.ActivityManager;
import android.content.Context;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/** What the engines need to know about the CPU. */
final class CpuInfo {

    private CpuInfo() {}

    /**
     * The cores that are not in the slowest cluster: on a phone with big and
     * little cores, the big ones (all clusters faster than the little one).
     * Where every core has the same top speed, or the speeds cannot be read,
     * all cores count.
     */
    static int bigCores() {
        List<Long> freqs = new ArrayList<>();
        File[] cpus = new File("/sys/devices/system/cpu").listFiles((d, name) -> name.matches("cpu[0-9]+"));
        if (cpus != null) {
            for (File cpu : cpus) {
                long f = readLong(new File(cpu, "cpufreq/cpuinfo_max_freq"));
                if (f > 0) freqs.add(f);
            }
        }
        int all = Runtime.getRuntime().availableProcessors();
        if (freqs.isEmpty()) return all;
        long min = Long.MAX_VALUE;
        for (long f : freqs) min = Math.min(min, f);
        int big = 0;
        for (long f : freqs) if (f > min) big++;
        return big == 0 ? freqs.size() : big;
    }

    /** Threads for an engine: the big cores less one, at least 1 and at most 4. */
    static int engineThreads() {
        return Math.max(1, Math.min(4, bigCores() - 1));
    }

    /**
     * Total memory (as Android reports it) a phone needs before CHSS runs a
     * second engine for evaluations: phones sold with 6 GB or more. Each
     * engine holds about 240 MB besides Maia and the WebView, which is too
     * much on a 4 GB phone (on a 4 GB emulator the system stopped responding).
     */
    static final long TWO_ENGINES_MIN_MEMORY = 5L << 30;

    /**
     * How the engines share the phone. With enough memory (each engine holds
     * its own copy of the network, about 240 MB with its hash) and at least
     * three big cores, the bot gets an engine of its own and a second engine,
     * in a process of its own (StockfishService), does the evaluations; the
     * big cores less one are split between them, the bot's side first and at
     * most 3 each. Otherwise one engine does both, with engineThreads().
     */
    static final class Plan {
        final boolean twoEngines;
        final int bigCores;
        final int singleThreads;
        final int mainThreads;
        final int evalThreads;
        final long totalMemory;
        final boolean lowRam;

        Plan(boolean twoEngines, int bigCores, int singleThreads, int mainThreads, int evalThreads, long totalMemory, boolean lowRam) {
            this.twoEngines = twoEngines;
            this.bigCores = bigCores;
            this.singleThreads = singleThreads;
            this.mainThreads = mainThreads;
            this.evalThreads = evalThreads;
            this.totalMemory = totalMemory;
            this.lowRam = lowRam;
        }
    }

    static Plan plan(Context context) {
        int big = bigCores();
        long total = 0;
        boolean lowRam = true;
        ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        if (am != null) {
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            total = mi.totalMem;
            lowRam = am.isLowRamDevice();
        }
        int single = engineThreads();
        boolean two = !lowRam && total >= TWO_ENGINES_MIN_MEMORY && big >= 3;
        if (!two) return new Plan(false, big, single, single, single, total, lowRam);
        int avail = Math.max(2, big - 1);
        int main = Math.min(3, (avail + 1) / 2);
        int eval = Math.max(1, Math.min(3, avail - main));
        return new Plan(true, big, single, main, eval, total, lowRam);
    }

    /** True if the CPU has the Armv8.2 dot product instructions (asimddp). */
    static boolean hasDotProduct() {
        try (BufferedReader r = new BufferedReader(new FileReader("/proc/cpuinfo"))) {
            String line;
            while ((line = r.readLine()) != null) {
                if (line.startsWith("Features") && line.matches(".*\\basimddp\\b.*")) return true;
            }
        } catch (IOException e) {
            // Unknown: the plain build.
        }
        return false;
    }

    private static long readLong(File f) {
        try (BufferedReader r = new BufferedReader(new FileReader(f))) {
            String s = r.readLine();
            return s == null ? -1 : Long.parseLong(s.trim());
        } catch (IOException | NumberFormatException e) {
            return -1;
        }
    }
}
