package cl.clillo.lighting.external.virtualdj;

import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;

/** Musical position maintained by OS2L beat messages and sampled independently of their arrival. */
public final class OS2LBeatClock {
    private static final double NANOS_PER_MINUTE = TimeUnit.MINUTES.toNanos(1);
    private static final int SHOW_BEATS = 32;
    private static final int PHRASE_BEATS = 16;
    private static final long PENDING_CUE_NANOS = TimeUnit.SECONDS.toNanos(2);

    private final LongSupplier time;
    private Beat last;
    private Object source;
    private long disconnectedAt;
    private Cue cue;
    private PendingCue pendingCue;
    private long cueRevision;
    private long beatSerial;

    OS2LBeatClock(LongSupplier time) {
        this.time = time;
    }

    synchronized void accept(Object sender, boolean change, int pos, double bpm, Double strength) {
        if (!Double.isFinite(bpm) || bpm <= 0) return;
        long now = time.getAsLong();
        boolean fresh = isFresh(now);
        if (fresh && source != sender) return;
        if (fresh && pos == last.pos && !change && bpm == last.bpm &&
                now - last.receivedAt < .5 * NANOS_PER_MINUTE / bpm) return;

        long index = Math.floorMod(pos, SHOW_BEATS);
        boolean resynced = source != sender;
        if (source == sender) {
            long distance = (long) pos - last.pos;
            if (distance == 0 || distance == 1 || (!change && distance > 1 && distance <= SHOW_BEATS)) {
                index = last.index + distance;
            } else if (!change && pos == 0 && Math.floorMod(last.pos, PHRASE_BEATS) == PHRASE_BEATS - 1) {
                // Algunos emisores reinician pos a cero al acabar cada frase.
                index = last.index + 1;
            } else {
                index += last.index / SHOW_BEATS * SHOW_BEATS;
                resynced = true;
            }
        }

        long timeout = (long) Math.clamp(3 * NANOS_PER_MINUTE / bpm,
                TimeUnit.MILLISECONDS.toNanos(1500), TimeUnit.SECONDS.toNanos(6));
        source = sender;
        last = new Beat(index, pos, bpm, change, strength, now, timeout);
        beatSerial++;
        if (resynced || (cue != null && index >= cue.autoAt)) cue = null;
        if (pendingCue != null) {
            if (pendingCue.source == sender && now - pendingCue.receivedAt < PENDING_CUE_NANOS) {
                activateCue(pendingCue.mode, now);
            }
            pendingCue = null;
        }
    }

    synchronized void command(Object sender, int id) {
        String mode = switch (id) {
            case 91, 101 -> "break";
            case 92, 102 -> "drop";
            default -> null;
        };
        if (mode == null) return;
        long now = time.getAsLong();
        if (isFresh(now)) {
            if (source == sender) activateCue(mode, now);
        } else {
            pendingCue = new PendingCue(sender, mode, now);
        }
    }

    private void activateCue(String mode, long now) {
        double startBeat = beatAt(now);
        long nextPhrase = (last.index / PHRASE_BEATS + 1) * PHRASE_BEATS;
        // VirtualDJ puede enviar el POI de un downbeat justo antes del propio beat.
        if (nextPhrase - startBeat <= .125) {
            startBeat = nextPhrase;
            nextPhrase += PHRASE_BEATS;
        }
        if (cue != null && cue.mode.equals(mode) && cue.autoAt == nextPhrase) return;
        cue = new Cue(mode, startBeat, nextPhrase, ++cueRevision);
    }

    private boolean isFresh(long now) {
        return source != null && now - last.receivedAt < last.timeout;
    }

    synchronized void disconnected(Object sender) {
        if (pendingCue != null && pendingCue.source == sender) pendingCue = null;
        if (source != sender) return;
        source = null;
        cue = null;
        disconnectedAt = time.getAsLong();
    }

    public synchronized Snapshot snapshot() {
        if (last == null) return null;
        long sampleTime = source == null ? disconnectedAt : time.getAsLong();
        long elapsed = sampleTime - last.receivedAt;
        long remaining = source == null ? 0 : Math.max(0, last.timeout - elapsed);
        return new Snapshot(beatAt(sampleTime), last.pos, last.bpm, last.change, last.strength,
                remaining > 0, remaining / 1_000_000.0, cue);
    }

    public synchronized PlaybackBeat playbackBeat() {
        long now = time.getAsLong();
        if (!isFresh(now)) return null;
        return new PlaybackBeat(beatSerial, last.pos, last.receivedAt, NANOS_PER_MINUTE / last.bpm,
                beatPhase(now));
    }

    private double beatAt(long sampleTime) {
        return last.index + beatPhase(sampleTime);
    }

    private double beatPhase(long sampleTime) {
        // El siguiente beat musical solo empieza cuando llega otro evento.
        return Math.min(.999999, (sampleTime - last.receivedAt) * last.bpm / NANOS_PER_MINUTE);
    }

    private record Beat(long index, int pos, double bpm, boolean change, Double strength, long receivedAt,
                        long timeout) { }

    private record PendingCue(Object source, String mode, long receivedAt) { }

    public record Cue(String mode, double startBeat, long autoAt, long revision) { }

    public record PlaybackBeat(long serial, int pos, long receivedAtNanos, double periodNanos, double phase) { }

    public record Snapshot(double beat, int pos, double bpm, boolean change, Double strength,
                           boolean active, double expiresInMs, Cue cue) { }
}
