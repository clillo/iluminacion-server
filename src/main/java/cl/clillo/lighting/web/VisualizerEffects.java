package cl.clillo.lighting.web;

import cl.clillo.lighting.config.FixtureConfig;
import cl.clillo.lighting.config.FixturesConfigService;
import cl.clillo.lighting.model.QLCEfx;
import cl.clillo.lighting.model.QLCEfxCircle;
import cl.clillo.lighting.model.QLCEfxLine;
import cl.clillo.lighting.model.QLCEfxMultiLine;
import cl.clillo.lighting.model.QLCEfxSpline;
import cl.clillo.lighting.model.QLCExecutionNode;
import cl.clillo.lighting.model.ShowCollection;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

final class VisualizerEffects {
    private static final int MAX_SAMPLES = 640;
    private static final int DEFAULT_CYCLE_BEATS = 8;
    // QLCEfxMultiLine genera 100 nodos por cada tramo del rebote.
    private static final int NODES_PER_BOUNCE_LEG = 100;

    private VisualizerEffects() { }

    static List<Entry> catalog() {
        var active = activeFixtures();
        return ShowCollection.getInstance().getShowList().stream()
                .map(show -> show.getFunction())
                .filter(QLCEfx.class::isInstance)
                .map(QLCEfx.class::cast)
                .map(effect -> describe(effect, active))
                .filter(entry -> entry != null)
                .sorted(Comparator.comparing(Entry::name, String.CASE_INSENSITIVE_ORDER)
                        .thenComparingInt(Entry::id))
                .toList();
    }

    static Preview find(int id) {
        var show = ShowCollection.getInstance().getShow(id);
        if (show == null || !(show.getFunction() instanceof QLCEfx effect)) return null;
        var entry = describe(effect, activeFixtures());
        if (entry == null) return null;

        List<QLCExecutionNode> nodes = effect.getNodes();
        int samples = Math.min(MAX_SAMPLES, nodes.size());
        if (samples < 2) return null;
        var positions = new LinkedHashMap<Integer, int[][]>();
        for (int fixtureId : entry.fixtureIds()) positions.put(fixtureId, new int[samples][]);
        for (int i = 0; i < samples; i++) {
            int node = (int) ((long) i * (nodes.size() - 1) / (samples - 1));
            for (var point : nodes.get(node).getScreenPoints()) {
                var track = positions.get(point.getFixtureId());
                if (track != null) {
                    track[i] = new int[]{(int) point.getRealX(), (int) point.getRealY()};
                }
            }
        }

        int cycleBeats = effect instanceof QLCEfxMultiLine
                ? Math.max(DEFAULT_CYCLE_BEATS, Math.ceilDiv(nodes.size(), NODES_PER_BOUNCE_LEG))
                : DEFAULT_CYCLE_BEATS;
        var tracks = positions.entrySet().stream().map(item -> new Track(item.getKey(), item.getValue())).toList();
        return new Preview(entry, cycleBeats, effect instanceof QLCEfxLine, tracks);
    }

    private static Map<Integer, FixtureConfig> activeFixtures() {
        return FixturesConfigService.getInstance().getConfig().getFixtures().stream()
                .filter(FixtureConfig::isActivo)
                .collect(Collectors.toMap(FixtureConfig::getId, Function.identity(), (first, second) -> first));
    }

    private static Entry describe(QLCEfx effect, Map<Integer, FixtureConfig> active) {
        String kind = switch (effect) {
            case QLCEfxCircle ignored -> "circle";
            case QLCEfxLine ignored -> "line";
            case QLCEfxMultiLine ignored -> "bounce";
            case QLCEfxSpline ignored -> "curve";
            default -> null;
        };
        if (kind == null || effect.getNodes().size() < 2) return null;
        var ids = effect.getFixtureList().stream().map(data -> data.getFixture().getId())
                .filter(active::containsKey).distinct().toList();
        if (ids.isEmpty()) return null;
        var models = ids.stream().map(id -> active.get(id).getModel()).distinct().sorted().toList();
        return new Entry(effect.getId(), effect.getName(), kind, models, ids);
    }

    record Entry(int id, String name, String kind, List<String> models, List<Integer> fixtureIds) { }
    record Track(int fixtureId, int[][] positions) { }
    record Preview(Entry effect, int cycleBeats, boolean pingPong, List<Track> tracks) { }
}
