package cl.clillo.lighting.external.dmx;

import cl.clillo.lighting.config.DmxMapService;
import cl.clillo.lighting.config.DmxMapService.DmxChannelEntry;
import cl.clillo.lighting.config.DmxMapService.FixtureRange;
import cl.clillo.lighting.external.virtualdj.OS2LBeatClock;
import cl.clillo.lighting.fixture.qlc.QLCFixture.ChannelType;
import cl.clillo.lighting.model.UniverseChannel;

import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;

public final class LiveDimmerChase {

    private static final long LEASE_NANOS = TimeUnit.SECONDS.toNanos(6);
    private static final long FRAME_NANOS = TimeUnit.SECONDS.toNanos(1) / 30;
    private static final double NANOS_PER_MINUTE = TimeUnit.MINUTES.toNanos(1);
    private static final LiveDimmerChase INSTANCE = new LiveDimmerChase(System::nanoTime);

    private final LongSupplier clock;
    private Run run;

    public static LiveDimmerChase getInstance() {
        return INSTANCE;
    }

    LiveDimmerChase(LongSupplier clock) {
        this.clock = clock;
    }

    public synchronized Status start(List<Integer> fixtureIds, Integer bpm) {
        return start(fixtureIds, bpm, null);
    }

    public synchronized Status start(List<Integer> fixtureIds, Integer bpm, OS2LBeatClock os2l) {
        validateBpm(bpm);
        if (fixtureIds == null || fixtureIds.size() < 2 || fixtureIds.size() > 512 ||
                fixtureIds.stream().anyMatch(Objects::isNull) || new HashSet<>(fixtureIds).size() != fixtureIds.size()) {
            throw new IllegalArgumentException("Selecciona al menos dos fixtures distintos.");
        }
        expire(clock.getAsLong());
        if (run != null) throw new IllegalStateException("Ya hay un chase Art-Net en marcha.");

        List<UniverseChannel> channels = resolveDimmers(fixtureIds);
        long now = clock.getAsLong();
        run = new Run(UUID.randomUUID(), channels, bpm, now, os2l);
        return new Status(run.id, bpm, 0);
    }

    public synchronized Status renew(UUID id, Integer bpm) {
        validateBpm(bpm);
        long now = clock.getAsLong();
        expire(now);
        if (run == null || !run.id.equals(id)) {
            throw new IllegalStateException("La sesión Art-Net terminó.");
        }

        double beat = run.os2l == null ? run.beatAt(now) : run.os2lBeat;
        if (run.os2l == null && run.bpm != bpm) {
            run.anchorBeat = beat;
            run.anchorTime = now;
            run.bpm = bpm;
        }
        run.lastContact = now;
        return new Status(id, bpm, beat);
    }

    public synchronized void stop(UUID id) {
        if (run != null && run.id.equals(id)) run = null;
    }

    public synchronized void stop() {
        run = null;
    }

    synchronized Frame frame() {
        long now = clock.getAsLong();
        expire(now);
        if (run == null) return null;

        if (run.os2l == null) return sampleFrame(run.channels, run.beatAt(now));

        if (now - run.lastFrameTime >= FRAME_NANOS) {
            run.lastFrameTime = now;
            var musical = run.os2l.snapshot();
            if (musical != null && (musical.active() || run.os2lFrame != null)) {
                run.os2lBeat = musical.beat();
                run.os2lFrame = sampleFrame(run.channels, run.os2lBeat);
            }
        }
        return run.os2lFrame;
    }

    private static Frame sampleFrame(List<UniverseChannel> channels, double beat) {
        long step = (long) beat;
        int last = channels.size() - 1;
        return new Frame(channels, indexAt(step, last), indexAt(step + 1, last), beat - step);
    }

    private void expire(long now) {
        if (run != null && now - run.lastContact >= LEASE_NANOS) run = null;
    }

    private static int indexAt(long step, int last) {
        // La misma secuencia de ida y vuelta que sampleChase en el visualizador.
        return last - Math.abs(last - (int) (step % (2 * last)));
    }

    private static void validateBpm(Integer bpm) {
        if (bpm == null || bpm < 30 || bpm > 300) {
            throw new IllegalArgumentException("El BPM debe estar entre 30 y 300.");
        }
    }

    private static List<UniverseChannel> resolveDimmers(List<Integer> ids) {
        DmxMapService patch = DmxMapService.getInstance();
        var ranges = patch.generateFixtureRanges();
        var channels = patch.generateDmxMap();

        return ids.stream().map(id -> {
            var matches = ranges.stream().filter(range -> range.getFixtureId() == id).toList();
            if (matches.size() != 1) {
                throw new IllegalArgumentException("El fixture #" + id + " no tiene un patch activo y único.");
            }

            FixtureRange range = matches.getFirst();
            String name = range.getFixtureName();
            if (range.isOverlaps()) {
                throw new IllegalArgumentException(name + " tiene un solapamiento en el patch DMX.");
            }
            if (range.getUniverse() < 1 || range.getUniverse() > ArtNet.MAX_UNIVERSES ||
                    range.getStartAddress() < 1 || range.getEndAddress() > 512) {
                throw new IllegalArgumentException(name + " está fuera de los universos o canales de salida.");
            }
            if ((name + " " + range.getFixtureModel()).toLowerCase(Locale.ROOT).contains("laser")) {
                throw new IllegalArgumentException(name + " solo está disponible en simulación.");
            }

            var dimmers = channels.stream().filter(channel -> channel.getFixtureId() == id)
                    .filter(channel -> {
                        ChannelType type = ChannelType.of(channel.getChannelName());
                        return type == ChannelType.DIMMER || type == ChannelType.MASTER_DIMMER;
                    }).toList();
            if (dimmers.size() != 1) {
                throw new IllegalArgumentException(name + " requiere un dimmer definido en el patch.");
            }
            DmxChannelEntry dimmer = dimmers.getFirst();
            return new UniverseChannel(dimmer.getUniverse(), dimmer.getChannel() - 1);
        }).toList();
    }

    public record Status(UUID id, int bpm, double beat) { }

    record Frame(List<UniverseChannel> channels, int from, int to, double mix) {
        byte[] apply(int universe, byte[] base) {
            byte[] output = base;
            for (int i = 0; i < channels.size(); i++) {
                UniverseChannel dimmer = channels.get(i);
                if (dimmer.universe() != universe) continue;
                if (output == base) output = base.clone();

                double level = i == from ? 1 - mix : i == to ? mix : 0;
                int channel = dimmer.channel();
                // El chase solo atenúa. Los apagados y la intensidad preparados por el operador se respetan.
                output[channel] = (byte) Math.round(Byte.toUnsignedInt(base[channel]) * level);
            }
            return output;
        }
    }

    private static final class Run {
        final UUID id;
        final List<UniverseChannel> channels;
        final OS2LBeatClock os2l;
        int bpm;
        long anchorTime;
        double anchorBeat;
        long lastContact;
        long lastFrameTime;
        double os2lBeat;
        Frame os2lFrame;

        Run(UUID id, List<UniverseChannel> channels, int bpm, long time, OS2LBeatClock os2l) {
            this.id = id;
            this.channels = channels;
            this.os2l = os2l;
            this.bpm = bpm;
            anchorTime = lastContact = time;
            lastFrameTime = time - FRAME_NANOS;
        }

        double beatAt(long time) {
            return anchorBeat + (time - anchorTime) * bpm / NANOS_PER_MINUTE;
        }
    }
}
