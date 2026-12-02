package cl.clillo.lighting.web;

import cl.clillo.lighting.config.DmxMapService;
import cl.clillo.lighting.config.DmxMapService.DmxChannelEntry;
import cl.clillo.lighting.fixture.qlc.QLCFixture.ChannelType;
import cl.clillo.lighting.model.QLCScene;
import cl.clillo.lighting.model.ShowCollection;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

final class VisualizerLivePatch {
    private static final Map<String, int[]> COLORS = Map.ofEntries(
            Map.entry("white", new int[]{255, 255, 255}),
            Map.entry("red", new int[]{255, 32, 30}),
            Map.entry("orange", new int[]{255, 132, 24}),
            Map.entry("yellow", new int[]{255, 228, 29}),
            Map.entry("green", new int[]{35, 255, 65}),
            Map.entry("blue", new int[]{44, 103, 255}),
            Map.entry("cyan", new int[]{40, 236, 255}),
            Map.entry("pink", new int[]{255, 112, 188}),
            Map.entry("magenta", new int[]{249, 45, 225}),
            Map.entry("blue/green", new int[]{36, 230, 165}),
            Map.entry("green/red", new int[]{255, 223, 51}),
            Map.entry("red/green", new int[]{255, 223, 51}),
            Map.entry("pink/green", new int[]{211, 240, 167})
    );

    private VisualizerLivePatch() { }

    static Map<String, Object> build() {
        var channels = DmxMapService.getInstance().generateDmxMap();
        var wheelFixtures = channels.stream()
                .filter(channel -> ChannelType.of(channel.getChannelName()) == ChannelType.COLOR_WHEEL)
                .map(DmxChannelEntry::getFixtureId).collect(Collectors.toSet());
        var wheelSlots = new HashMap<Integer, Map<Integer, WheelSlot>>();
        if (!wheelFixtures.isEmpty()) {
            for (var show : ShowCollection.getInstance().getShowList()) {
                if (!(show.getFunction() instanceof QLCScene scene) || scene.getQlcPointList() == null ||
                        scene.getName() == null) continue;
                var color = COLORS.get(scene.getName().strip().toLowerCase(Locale.ROOT));
                if (color == null) continue;

                for (var point : scene.getQlcPointList()) {
                    int fixtureId = point.getFixture().getId();
                    if (point.getChannelType() == ChannelType.COLOR_WHEEL && wheelFixtures.contains(fixtureId)) {
                        wheelSlots.computeIfAbsent(fixtureId, key -> new HashMap<>())
                                .putIfAbsent(point.getData(), new WheelSlot(scene.getName(), color));
                    }
                }
            }
        }
        return Map.of("channels", channels, "wheelSlots", wheelSlots);
    }

    record WheelSlot(String name, int[] rgb) { }
}
