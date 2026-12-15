package io.github.ruskicoder.chss.engines;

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
