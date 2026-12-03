package cl.clillo.lighting.executor;

import cl.clillo.lighting.config.FixtureListBuilder;
import cl.clillo.lighting.external.dmx.Dmx;
import cl.clillo.lighting.external.virtualdj.OS2LBeatClock.PlaybackBeat;
import cl.clillo.lighting.model.ColorsCatalog;
import cl.clillo.lighting.model.QLCDirection;
import cl.clillo.lighting.model.QLCFakeStep;
import cl.clillo.lighting.model.QLCPoint;
import cl.clillo.lighting.model.QLCSequence;
import cl.clillo.lighting.model.QLCStep;
import cl.clillo.lighting.model.Show;
import cl.clillo.lighting.model.ShowCollection;
import lombok.extern.slf4j.Slf4j;

import java.util.List;
import java.util.Map;
import java.util.Random;

@Slf4j
public class QLCSequenceExecutor extends AbstractExecutor {

    private final QLCSequence sequence;
    private final Random random = new Random();
    private final Dmx dmx = Dmx.getInstance();
    private List<QLCStep> steps;
    private long lastBeatSerial;
    private int lastSubdivision;
    private long sampledActivation;
    private long sampledAnchorMillis;
    private long sampledAnchorBeat;
    private double sampledAnchorFrame;
    private double sampledPosition;
    private int lastSampledFrame;

    public QLCSequenceExecutor(final Show show) {
        super(show, ((QLCSequence)show.getFunction()).getQlcStepList());
        sequence = show.getFunction();
        steps = sequence.getQlcStepList();
    }

    void tick(long now, PlaybackBeat beat) {
        var mode = show.getVdjType();
        if (sequence.getSamplesPerBeat() > 0) {
            renderBeatFrame(now, mode == IOS2LEventListener.Type.UNIVERSAL ? null : beat);
            return;
        }
        if (mode == IOS2LEventListener.Type.UNIVERSAL || beat == null) {
            if (show.getNextExecutionTime() < now) {
                useSteps(sequence.getQlcStepList());
                executeStep(now);
            }
            return;
        }

        int beatsPerStep = switch (mode) {
            case BEAT_X_2 -> 2;
            case BEAT_X_4 -> 4;
            case BEAT_X_8 -> 8;
            case BEAT_X_16 -> 16;
            default -> 1;
        };
        int subdivisions = switch (mode) {
            case BEAT_D_2 -> 2;
            case BEAT_D_4 -> 4;
            default -> 1;
        };
        if (Math.floorMod(beat.pos(), beatsPerStep) != 0) return;
        int subdivision = (int) (beat.phase() * subdivisions);
        long pulseTime = beat.receivedAtNanos() + (long) (subdivision * beat.periodNanos() / subdivisions);
        if (pulseTime - show.getStartedAtNanos() < 0 ||
                (beat.serial() == lastBeatSerial && subdivision == lastSubdivision)) return;

        lastBeatSerial = beat.serial();
        lastSubdivision = subdivision;
        useSteps(sequence.getQlcStepWithoutFade());
        executeStep(now);
    }

    private void renderBeatFrame(long now, PlaybackBeat beat) {
        long start = show.getStartedAtNanos();
        if (sampledActivation != start || show.isFirstTimeExecution()) {
            sampledActivation = start;
            sampledAnchorMillis = now;
            sampledAnchorBeat = 0;
            sampledAnchorFrame = 0;
            sampledPosition = 0;
            lastSampledFrame = -1;
            show.setFirstTimeExecution(false);
        }

        int samples = sequence.getSamplesPerBeat();
        if (beat != null) {
            if (beat.receivedAtNanos() - start < 0) return;
            if (sampledAnchorBeat == 0) {
                sampledAnchorBeat = beat.serial();
                sampledAnchorFrame = sampledPosition;
            }
            sampledPosition = sampledAnchorFrame + (beat.serial() - sampledAnchorBeat + beat.phase()) * samples;
        } else {
            if (sampledAnchorBeat != 0) {
                sampledAnchorBeat = 0;
                sampledAnchorMillis = now;
                sampledAnchorFrame = sampledPosition;
            }
            sampledPosition = sampledAnchorFrame +
                    Math.max(0, now - sampledAnchorMillis) * sequence.getBeatFrameReferenceBpm() * samples / 60_000.0;
        }

        var frames = sequence.getQlcStepWithoutFade();
        int frame = (int) Math.min(sampledPosition, frames.size() - 1);
        if (frame == lastSampledFrame) return;
        for (var point : frames.get(frame).getPointList()) dmx.send(point);
        lastSampledFrame = frame;
    }

    private void useSteps(List<QLCStep> next) {
        if (steps == next) return;
        if (!steps.isEmpty() && !show.isFirstTimeExecution()) {
            int index = actualStep;
            int direction = sequence.getDirection() == QLCDirection.BACKWARD ? -1 : 1;
            while (steps.get(index) instanceof QLCFakeStep) {
                index = Math.floorMod(index + direction, steps.size());
            }
            actualStep = next.indexOf(steps.get(index));
        }
        steps = next;
        useStepCount(steps.size());
    }

    @Override
    public void executeDefaultScheduler() {
        useSteps(sequence.getQlcStepList());
        executeStep(System.currentTimeMillis());
    }

    private void executeStep(long now) {
        if (steps.isEmpty()) return;
        direction = sequence.getDirection();
        runOrder = sequence.getRunOrder();
        preExecuteDefaultScheduler();

        final QLCStep step = steps.get(actualStep);

   //     log.info("executing {} sequence {}: id [{}] step id[{}] Points: {}", show.getName(), actualStep, sequence.getId(), step.getId(), step.getPointList());
        log.info("executing {} sequence {}: id [{}] step id[{}] Direction: {} Run Order: {}", show.getName(), actualStep, sequence.getId(), step.getId(), sequence.getDirection(), sequence.getRunOrder());

        // Regenerar puntos aleatorios si es necesario
        if (sequence.getUseRandomColors() != null && sequence.getUseRandomColors() && !step.getRandomLedFixtures().isEmpty()) {
            regenerateRandomPoints(step);
        }

        postExecuteDefaultScheduler(step);

        show.setNextExecutionTime(now + step.getFadeIn() + step.getHold() + step.getFadeOut());
    }

    private void regenerateRandomPoints(QLCStep step) {
        if (sequence.getRandomColorPool() == null || sequence.getRandomColorPool().isEmpty()) {
            return;
        }

        final Map<String, ColorsCatalog.ColorEntry> palette = ColorsCatalog.getAll();
        final FixtureListBuilder fixtureListBuilder = ShowCollection.getInstance().getQlcModel();

        for (Map.Entry<Integer, Integer> entry : step.getRandomLedFixtures().entrySet()) {
            int ledIndex = entry.getKey();
            int fixtureId = entry.getValue();

            // Seleccionar color aleatorio
            String randomColorName = sequence.getRandomColorPool().get(random.nextInt(sequence.getRandomColorPool().size()));
            ColorsCatalog.ColorEntry color = palette.get(randomColorName);
            
            if (color == null) {
                log.warn("Random color '{}' not found in palette; defaulting to off for LED {} fixture {}", randomColorName, ledIndex, fixtureId);
                // Crear colorEntry con valores 0 usando ObjectMapper
                try {
                    final com.fasterxml.jackson.databind.ObjectMapper mapper = new com.fasterxml.jackson.databind.ObjectMapper();
                    final java.util.Map<String, Integer> map = new java.util.HashMap<>();
                    map.put("r", 0);
                    map.put("g", 0);
                    map.put("b", 0);
                    map.put("w", 0);
                    color = mapper.convertValue(map, ColorsCatalog.ColorEntry.class);
                } catch (Exception e) {
                    log.error("Error creating default color entry", e);
                    continue;
                }
            } else {
                log.debug("Selected random color '{}' for LED {} fixture {} in step {}", randomColorName, ledIndex, fixtureId, step.getId());
            }

            // Obtener fixture
            final cl.clillo.lighting.fixture.qlc.QLCFixture fixture = fixtureListBuilder.getFixture(fixtureId);
            if (fixture == null) {
                log.warn("Fixture {} not found for random LED {}", fixtureId, ledIndex);
                continue;
            }

            // Generar puntos RGBW para este LED
            int baseChannel = cl.clillo.lighting.fixture.qlc.BeeEyeChannels.ledBase(ledIndex);
            List<QLCPoint> randomPoints = List.of(
                    QLCPoint.buildRawPoint(fixture, baseChannel + 0, color.getR()),
                    QLCPoint.buildRawPoint(fixture, baseChannel + 1, color.getG()),
                    QLCPoint.buildRawPoint(fixture, baseChannel + 2, color.getB()),
                    QLCPoint.buildRawPoint(fixture, baseChannel + 3, color.getW())
            );

            // Enviar puntos aleatorios directamente
            for (QLCPoint point : randomPoints) {
                if (point != null) {
                    dmx.send(point);
                }
            }
        }
    }

}
