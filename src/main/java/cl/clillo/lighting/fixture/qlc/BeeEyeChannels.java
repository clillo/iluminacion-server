package cl.clillo.lighting.fixture.qlc;

/**
 * Layout DMX relativo del Moving Head Bee Eye (índices 0-based dentro del fixture).
 */
public final class BeeEyeChannels {

    /** Primer canal LED (red.bee.1). */
    public static final int FIRST_LED = 21;

    /** Canales por LED (R,G,B,W). */
    public static final int CHANNELS_PER_LED = 4;

    private BeeEyeChannels() {
    }

    public static int ledBase(final int ledIndex) {
        return FIRST_LED + Math.max(0, ledIndex) * CHANNELS_PER_LED;
    }
}
