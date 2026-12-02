package cl.clillo.lighting.web;

import cl.clillo.lighting.config.FixtureConfig;
import cl.clillo.lighting.config.FixtureTypeConfig;
import cl.clillo.lighting.config.FixturesConfig;
import cl.clillo.lighting.config.FixturesConfigService;
import cl.clillo.lighting.config.FixturesTypesConfigService;
import cl.clillo.lighting.external.dmx.Dmx;
import cl.clillo.lighting.fixture.qlc.BeeEyeChannels;
import lombok.extern.slf4j.Slf4j;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Gestiona el estado de todos los BeeEye escuchando los valores DMX.
 * Los canales base de LED se toman del patch actual (fixtures-config), no de valores fijos.
 */
@Slf4j
public class BeeEyeStateManager implements Dmx.DmxListener {

    private final Map<String, BeeEyeState> beeEyes = new ConcurrentHashMap<>();
    private boolean listenerRegistered = false;

    public BeeEyeStateManager() {
        reloadFromConfig();
    }

    /**
     * Recarga BeeEyes activos desde fixtures-config.yaml.
     * baseChannel = address YAML (1-based) - 1 + {@link BeeEyeChannels#FIRST_LED}
     * (mismo valor que {@code fixture.getDMXChannel(21)}).
     */
    public synchronized void reloadFromConfig() {
        beeEyes.clear();

        FixturesConfig fixturesConfig = FixturesConfigService.getInstance().getConfig();
        FixturesTypesConfigService typesConfigService = FixturesTypesConfigService.getInstance();
        if (fixturesConfig == null || fixturesConfig.getFixtures() == null) {
            log.warn("BeeEyeStateManager: no hay fixtures-config; sin BeeEyes");
            ensureListener();
            return;
        }

        for (FixtureConfig fixtureConfig : fixturesConfig.getFixtures()) {
            if (!fixtureConfig.isActivo()) {
                continue;
            }
            if (!isBeeEye(fixtureConfig, typesConfigService)) {
                continue;
            }

            // address en YAML es 1-based; getDMXChannel(int) usa address 0-based interno
            int ledBaseChannel = (fixtureConfig.getAddress() - 1) + BeeEyeChannels.FIRST_LED;
            beeEyes.put(fixtureConfig.getName(),
                    new BeeEyeState(fixtureConfig.getName(), ledBaseChannel, fixtureConfig.getUniverse()));
            log.info("BeeEye '{}' LED base DMX index {} (fixture start {})",
                    fixtureConfig.getName(), ledBaseChannel, fixtureConfig.getAddress());
        }

        ensureListener();
        log.info("BeeEyeStateManager loaded {} BeeEye fixtures from config", beeEyes.size());
    }

    private void ensureListener() {
        if (!listenerRegistered) {
            Dmx.getInstance().addListener(this);
            listenerRegistered = true;
        }
    }

    private static boolean isBeeEye(final FixtureConfig fixtureConfig,
                                    final FixturesTypesConfigService typesConfigService) {
        String model = fixtureConfig.getModel();
        if (model != null && model.toLowerCase().contains("bee eye")) {
            return true;
        }
        String name = fixtureConfig.getName();
        if (name != null && name.toLowerCase().contains("beeeye")) {
            return true;
        }
        FixtureTypeConfig type = typesConfigService.getFixtureType(model);
        return type != null && type.getName() != null
                && type.getName().toLowerCase().contains("bee eye");
    }

    @Override
    public void onDmxValueSent(int universe, int dmxChannel, int value) {
        for (BeeEyeState beeEye : beeEyes.values()) {
            if (beeEye.getUniverse() == universe) {
                beeEye.setValue(dmxChannel, value);
            }
        }
    }

    public List<Map<String, Object>> getAllStates() {
        List<Map<String, Object>> states = new ArrayList<>();
        for (BeeEyeState beeEye : beeEyes.values()) {
            states.add(beeEye.toMap());
        }
        return states;
    }

    public BeeEyeState getBeeEye(String name) {
        return beeEyes.get(name);
    }
}
