package cl.clillo.lighting.executor;

import cl.clillo.lighting.external.dmx.Dmx;
import cl.clillo.lighting.model.Chaser;
import cl.clillo.lighting.model.QLCDirection;
import cl.clillo.lighting.model.QLCPoint;
import cl.clillo.lighting.model.QLCRunOrder;
import cl.clillo.lighting.model.QLCSequence;
import cl.clillo.lighting.model.QLCStep;
import cl.clillo.lighting.model.Sequenceable;
import cl.clillo.lighting.model.Show;
import cl.clillo.lighting.model.ShowCollection;

import java.security.SecureRandom;
import java.util.List;

public abstract class AbstractExecutor {

    private final SecureRandom random = new SecureRandom();
    private final Dmx dmx = Dmx.getInstance();
    protected final Show show;
    protected int actualStep;
    private int totalSteps;
    protected QLCDirection direction;
    protected QLCRunOrder runOrder;
    protected boolean executing;

    protected AbstractExecutor(final Show show, final List<QLCStep> stepList) {
        this.show = show;
        totalSteps = stepList.size()-1;
        direction = QLCDirection.FORWARD;
        runOrder = QLCRunOrder.LOOP;
    }

    protected AbstractExecutor(final Show show, final int totalSteps) {
        this.show = show;
        this.totalSteps = totalSteps - 1;
        direction = QLCDirection.FORWARD;
        runOrder = QLCRunOrder.LOOP;
    }

    public void executeDefaultScheduler(){
        if (show.isFirstTimeExecution()){
            if (runOrder == QLCRunOrder.RANDOM)
                calcRandomNextStep();
            else
                actualStep = 0;
            show.setFirstTimeExecution(false);
            start();
        }
    }

    protected void preExecuteDefaultScheduler(){
        if (show.isFirstTimeExecution()){
            show.setFirstTimeExecution(false);
            if (runOrder == QLCRunOrder.RANDOM)
                calcRandomNextStep();
            else
                actualStep = 0;
            start();
        }
    }

    protected void postExecuteDefaultScheduler(final QLCStep step){
        for (QLCPoint point: step.getPointList()) {
            dmx.send(point);
        }

        postExecuteDefaultScheduler();

    }

    protected void blackout(Chaser chaser){
        List<QLCPoint> blackoutPoints = ShowCollection.getInstance().getBlackoutPointList();
        for (QLCPoint point: blackoutPoints) {
            dmx.send(point);
        }
        for (Show show: ShowCollection.getInstance().getShowList()) {
            if (show.getId()!= chaser.getId())
               show.setExecuting(false);
        }
    }

    protected void postExecuteDefaultScheduler(){

        if (show.getFunction() instanceof Sequenceable) {
            direction = ((Sequenceable)show.getFunction()).getDirection();
            runOrder  = ((Sequenceable)show.getFunction()).getRunOrder();
        }

        if (runOrder == QLCRunOrder.RANDOM){
            calcRandomNextStep();
            return;
        }

        if (direction==QLCDirection.FORWARD)
            forward();
        else
            backward();

    }

    private void calcRandomNextStep(){
        if (totalSteps <= 0) {
            actualStep = 0;
            return;
        }
        int next = actualStep;
        while (next==actualStep)
            next = random.nextInt(totalSteps+1);
        actualStep = next;
    }

    public void executeOS2LScheduler(){}

    protected void useStepCount(int count) {
        totalSteps = count - 1;
    }

    private void forward(){
        actualStep++;
        if (actualStep==totalSteps && runOrder == QLCRunOrder.PINGPONG){
             if (show.getFunction() instanceof Sequenceable)
               ((Sequenceable)show.getFunction()).setDirection(QLCDirection.BACKWARD);


            show.setNextExecutionTime(System.currentTimeMillis());
            return;
        }

        if (actualStep>totalSteps){
            actualStep=0;
        }
    }

    private void backward(){
        actualStep--;

        if (actualStep==0 && runOrder == QLCRunOrder.PINGPONG){
            if (show.getFunction() instanceof Sequenceable)
                ((Sequenceable)show.getFunction()).setDirection(QLCDirection.FORWARD);
            show.setNextExecutionTime(System.currentTimeMillis());
            return;
        }

        if (actualStep<0){
            actualStep=totalSteps;
        }
    }

    public boolean isExecuting() {
        return executing;
    }

    public void stop(){

    }

    public void start(){

    }
}
