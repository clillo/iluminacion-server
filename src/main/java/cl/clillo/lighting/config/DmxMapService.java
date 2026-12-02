package cl.clillo.lighting.config;

import lombok.Data;
import lombok.extern.slf4j.Slf4j;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Servicio para generar el mapa DMX combinando la configuración de fixtures y tipos.
 * Detecta solapamientos de dirección entre fixtures activos del mismo universo.
 */
@Slf4j
public class DmxMapService {

    private static final class InstanceHolder {
        private static final DmxMapService instance = new DmxMapService();
    }

    public static DmxMapService getInstance() {
        return InstanceHolder.instance;
    }

    private DmxMapService() {
    }

    /**
     * Representa una entrada en el mapa DMX (un canal de un fixture).
     */
    @Data
    public static class DmxChannelEntry {
        private int universe;
        private int channel;
        private String fixtureName;
        private int fixtureId;
        private String fixtureModel;
        private int channelIndex; // Índice del canal dentro del fixture (0-based)
        private String channelName; // Nombre del canal si está disponible
    }

    /**
     * Rango de direcciones DMX ocupado por un fixture activo.
     */
    @Data
    public static class FixtureRange {
        private int fixtureId;
        private String fixtureName;
        private String fixtureModel;
        private int universe;
        private int startAddress;
        private int endAddress;
        private int channelCount;
        private boolean overlaps;
    }

    /**
     * Conflicto: un canal DMX reclamado por más de un fixture.
     */
    @Data
    public static class OverlapConflict {
        private int universe;
        private int channel;
        private List<DmxChannelEntry> fixtures = new ArrayList<>();
    }

    /**
     * Genera el mapa completo de canales DMX.
     * @return Lista de entradas ordenadas por universo y canal
     */
    public List<DmxChannelEntry> generateDmxMap() {
        List<DmxChannelEntry> map = new ArrayList<>();

        FixturesConfigService fixturesConfigService = FixturesConfigService.getInstance();
        FixturesTypesConfigService typesConfigService = FixturesTypesConfigService.getInstance();

        FixturesConfig fixturesConfig = fixturesConfigService.getConfig();
        if (fixturesConfig == null || fixturesConfig.getFixtures() == null) {
            log.warn("No hay configuración de fixtures disponible");
            return map;
        }

        for (FixtureConfig fixtureConfig : fixturesConfig.getFixtures()) {
            if (!fixtureConfig.isActivo()) {
                continue;
            }

            FixtureTypeConfig fixtureType = typesConfigService.getFixtureType(fixtureConfig.getModel());
            if (fixtureType == null) {
                log.warn("No se encontró tipo de fixture para modelo: {}", fixtureConfig.getModel());
                continue;
            }

            int channelCount = resolveChannelCount(fixtureType);
            if (channelCount == 0) {
                log.warn("Fixture {} tiene 0 canales", fixtureConfig.getName());
                continue;
            }

            int startAddress = fixtureConfig.getAddress();
            int universe = fixtureConfig.getUniverse();
            List<String> channelNames = fixtureType.getChannels();

            for (int i = 0; i < channelCount; i++) {
                DmxChannelEntry entry = new DmxChannelEntry();
                entry.setUniverse(universe);
                entry.setChannel(startAddress + i);
                entry.setFixtureName(fixtureConfig.getName());
                entry.setFixtureId(fixtureConfig.getId());
                entry.setFixtureModel(fixtureConfig.getModel());
                entry.setChannelIndex(i);

                if (channelNames != null && i < channelNames.size() && channelNames.get(i) != null) {
                    entry.setChannelName(channelNames.get(i));
                } else {
                    entry.setChannelName("Channel " + (i + 1));
                }

                map.add(entry);
            }
        }

        map.sort(Comparator
                .comparing(DmxChannelEntry::getUniverse)
                .thenComparing(DmxChannelEntry::getChannel)
                .thenComparing(DmxChannelEntry::getFixtureId));

        return map;
    }

    /**
     * Rangos de cada fixture activo (para la franja visual de patch).
     */
    public List<FixtureRange> generateFixtureRanges() {
        List<FixtureRange> ranges = new ArrayList<>();
        FixturesConfigService fixturesConfigService = FixturesConfigService.getInstance();
        FixturesTypesConfigService typesConfigService = FixturesTypesConfigService.getInstance();
        FixturesConfig fixturesConfig = fixturesConfigService.getConfig();
        if (fixturesConfig == null || fixturesConfig.getFixtures() == null) {
            return ranges;
        }

        for (FixtureConfig fixtureConfig : fixturesConfig.getFixtures()) {
            if (!fixtureConfig.isActivo()) {
                continue;
            }
            FixtureTypeConfig fixtureType = typesConfigService.getFixtureType(fixtureConfig.getModel());
            if (fixtureType == null) {
                continue;
            }
            int channelCount = resolveChannelCount(fixtureType);
            if (channelCount == 0) {
                continue;
            }

            FixtureRange range = new FixtureRange();
            range.setFixtureId(fixtureConfig.getId());
            range.setFixtureName(fixtureConfig.getName());
            range.setFixtureModel(fixtureConfig.getModel());
            range.setUniverse(fixtureConfig.getUniverse());
            range.setStartAddress(fixtureConfig.getAddress());
            range.setEndAddress(fixtureConfig.getAddress() + channelCount - 1);
            range.setChannelCount(channelCount);
            ranges.add(range);
        }

        ranges.sort(Comparator
                .comparing(FixtureRange::getUniverse)
                .thenComparing(FixtureRange::getStartAddress)
                .thenComparing(FixtureRange::getFixtureId));

        markOverlappingRanges(ranges);
        return ranges;
    }

    /**
     * Canales donde hay más de un fixture (mismo universo + canal).
     */
    public List<OverlapConflict> detectOverlaps() {
        Map<String, OverlapConflict> byKey = new LinkedHashMap<>();
        for (DmxChannelEntry entry : generateDmxMap()) {
            String key = entry.getUniverse() + ":" + entry.getChannel();
            OverlapConflict conflict = byKey.computeIfAbsent(key, k -> {
                OverlapConflict c = new OverlapConflict();
                c.setUniverse(entry.getUniverse());
                c.setChannel(entry.getChannel());
                return c;
            });
            conflict.getFixtures().add(entry);
        }

        List<OverlapConflict> overlaps = new ArrayList<>();
        for (OverlapConflict conflict : byKey.values()) {
            if (conflict.getFixtures().size() > 1) {
                overlaps.add(conflict);
            }
        }
        return overlaps;
    }

    /**
     * Mapa canal → universo → lista de ocupantes (puede haber más de uno si hay solape).
     */
    public Map<Integer, Map<Integer, List<DmxChannelEntry>>> generateFullDmxMap(int maxChannels) {
        Map<Integer, Map<Integer, List<DmxChannelEntry>>> fullMap = new TreeMap<>();

        FixturesConfigService fixturesConfigService = FixturesConfigService.getInstance();
        FixturesConfig fixturesConfig = fixturesConfigService.getConfig();
        int maxUniverses = fixturesConfig != null ? fixturesConfig.getMaxUniverses() : 2;

        for (int channel = 1; channel <= maxChannels; channel++) {
            Map<Integer, List<DmxChannelEntry>> universeMap = new TreeMap<>();
            for (int universe = 1; universe <= maxUniverses; universe++) {
                universeMap.put(universe, new ArrayList<>());
            }
            fullMap.put(channel, universeMap);
        }

        for (DmxChannelEntry entry : generateDmxMap()) {
            if (entry.getChannel() < 1 || entry.getChannel() > maxChannels) {
                continue;
            }
            Map<Integer, List<DmxChannelEntry>> universeMap = fullMap.get(entry.getChannel());
            if (universeMap == null) {
                continue;
            }
            universeMap.computeIfAbsent(entry.getUniverse(), k -> new ArrayList<>()).add(entry);
        }

        return fullMap;
    }

    public Map<Integer, Map<Integer, List<DmxChannelEntry>>> generateFullDmxMap() {
        return generateFullDmxMap(512);
    }

    public Map<String, Object> buildApiPayload() {
        List<DmxChannelEntry> map = generateDmxMap();
        List<FixtureRange> ranges = generateFixtureRanges();
        List<OverlapConflict> overlaps = detectOverlaps();
        Map<Integer, Map<Integer, List<DmxChannelEntry>>> fullMap = generateFullDmxMap();

        int overlapChannels = overlaps.size();
        int overlapFixtures = (int) ranges.stream().filter(FixtureRange::isOverlaps).count();

        Map<String, Object> payload = new HashMap<>();
        payload.put("dmxMap", map);
        payload.put("fullDmxMap", fullMap);
        payload.put("fixtureRanges", ranges);
        payload.put("overlaps", overlaps);
        payload.put("overlapChannelCount", overlapChannels);
        payload.put("overlapFixtureCount", overlapFixtures);
        payload.put("maxChannels", 512);
        return payload;
    }

    /**
     * Mismo criterio que el runtime ({@link FixtureTypeConfig#getChannelsArray()}):
     * si hay lista de canales, esa define el footprint real (channelCount puede estar desactualizado).
     */
    private static int resolveChannelCount(final FixtureTypeConfig fixtureType) {
        if (fixtureType.getChannels() != null && !fixtureType.getChannels().isEmpty()) {
            return fixtureType.getChannels().size();
        }
        return fixtureType.getChannelCount() != null ? fixtureType.getChannelCount() : 0;
    }

    private static void markOverlappingRanges(final List<FixtureRange> ranges) {
        for (int i = 0; i < ranges.size(); i++) {
            FixtureRange a = ranges.get(i);
            for (int j = i + 1; j < ranges.size(); j++) {
                FixtureRange b = ranges.get(j);
                if (a.getUniverse() != b.getUniverse()) {
                    continue;
                }
                if (a.getEndAddress() < b.getStartAddress() || b.getEndAddress() < a.getStartAddress()) {
                    continue;
                }
                a.setOverlaps(true);
                b.setOverlaps(true);
            }
        }
    }
}
