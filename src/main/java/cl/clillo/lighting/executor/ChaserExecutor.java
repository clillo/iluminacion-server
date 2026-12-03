package cl.clillo.lighting.executor;

import cl.clillo.lighting.external.virtualdj.OS2LBeatClock.PlaybackBeat;
import cl.clillo.lighting.model.Chaser;
import cl.clillo.lighting.model.ChaserStep;
import cl.clillo.lighting.model.Show;
import lombok.extern.slf4j.Slf4j;

@Slf4j
public class ChaserExecutor extends AbstractExecutor {

    private final Chaser chaser;
    private ChaserExecutorShowListener chaserExecutorShowListener;
    private long activation;
    private boolean followingBeats;
    private long lastBeatSerial;
    private double lastBeatPhase;
    private long nextBeatSerial;

    public ChaserExecutor(final Show show) {
        super(show, ((Chaser)show.getFunction()).getChaserSteps().size());
        chaser = show.getFunction();

    }

    void tick(long now, PlaybackBeat beat) {
        int referenceBpm = chaser.getBeatReferenceBpm();
        if (referenceBpm <= 0) {
            if (show.getNextExecutionTime() < now) executeDefaultScheduler();
            return;
        }

        long start = show.getStartedAtNanos();
        if (activation != start) {
            activation = start;
            followingBeats = false;
            lastBeatSerial = 0;
        }
        double referenceMillis = 60_000.0 / referenceBpm;

        if (beat == null) {
            if (followingBeats) {
                double remaining = Math.max(0, nextBeatSerial - lastBeatSerial - lastBeatPhase);
                show.setNextExecutionTime(now + (long) Math.ceil(remaining * referenceMillis));
                followingBeats = false;
            }
            if (show.getNextExecutionTime() < now) executeDefaultScheduler();
            return;
        }

        if (beat.receivedAtNanos() - start < 0) return;
        lastBeatPhase = beat.phase();
        if (beat.serial() == lastBeatSerial) return;
        lastBeatSerial = beat.serial();

        if (!followingBeats) {
            long remaining = Math.max(0, show.getNextExecutionTime() - now);
            nextBeatSerial = beat.serial() + (long) Math.ceil(remaining / referenceMillis);
            followingBeats = true;
        }
        if (beat.serial() >= nextBeatSerial) {
            long duration = executeStep(beat);
            nextBeatSerial = beat.serial() + Math.max(1, Math.round(duration / referenceMillis));
        }
    }

    @Override
    public void executeDefaultScheduler() {
        executeStep(null);
    }

    private long executeStep(PlaybackBeat beat) {
        if (chaser.getBlackoutShow() == null || chaser.getChaserSteps().isEmpty()) return 0;
        boolean clearOutput = show.isFirstTimeExecution() || chaser.isBlackoutBetweenSteps();
        preExecuteDefaultScheduler();
        executing = true;

        for (ChaserStep chaserStep: chaser.getChaserSteps()) {
            chaserStep.getShow().setExecuting(false);
            if (chaserExecutorShowListener!=null)
                chaserExecutorShowListener.stopExecuting(chaserStep.getShow());

        }

        if (clearOutput) {
            chaser.getBlackoutShow().setExecuting(true);
            blackout(chaser);
        }

        final ChaserStep chaserStep = chaser.getChaserSteps().get(actualStep);
        if (beat == null) chaserStep.getShow().setExecuting(true);
        else chaserStep.getShow().startAtNanos(beat.receivedAtNanos());
        if (chaserExecutorShowListener!=null)
            chaserExecutorShowListener.startExecuting(chaserStep.getShow());

        long nextStepExecInMillis = ((long) chaserStep.getFadeIn() + chaserStep.getHold() + chaserStep.getFadeOut())
                * chaser.getSpeed();
        log.info("executing {} chaser {}: id [{}] show[{}] chaserStep id[{}] nextStepExecInMillis [{}]", show.getName(), actualStep, chaser.getId(), chaserStep.getShow().getName(), chaserStep.getId(), nextStepExecInMillis);

        show.setNextExecutionTime(System.currentTimeMillis() + nextStepExecInMillis);

        postExecuteDefaultScheduler();
        return nextStepExecInMillis;
    }

    @Override
    public void stop(){
        for (ChaserStep chaserStep: chaser.getChaserSteps()) {
            chaserStep.getShow().setExecuting(false);
            if (chaserExecutorShowListener!=null)
                chaserExecutorShowListener.stopExecuting(chaserStep.getShow());
        }

        if (chaser.getBlackoutShow() == null || (!executing && !chaser.isBlackoutBetweenSteps()))
            return;
        executing = false;
        chaser.getBlackoutShow().setExecuting(true);
        log.info("Blackout: "+chaser.getBlackoutShow().getName()+"\t"+chaser.getBlackoutShow().isExecuting());
    }

    public void setChaserExecutorShowListener(ChaserExecutorShowListener chaserExecutorShowListener) {
        this.chaserExecutorShowListener = chaserExecutorShowListener;
    }
}
