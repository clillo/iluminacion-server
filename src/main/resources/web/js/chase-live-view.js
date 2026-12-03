import { isSpider, spiderBars, spiderCenter } from './chase-spider.js?v=1';
import { derbyRotationRate, isDerby } from './chase-derby.js?v=3';
import { isLaser, readLaser } from './chase-laser.js?v=1';
import { beamStrobeRate, derbyStrobeRate } from './chase-strobe.js?v=1';

const WHITE = [255, 255, 255];
const RGBW = new Map([
    ['red', 'red'], ['rojo', 'red'], ['green', 'green'], ['verde', 'green'],
    ['blue', 'blue'], ['azul', 'blue'], ['white', 'white'], ['blanco', 'white']
]);

export function buildLiveProfiles({ channels, wheelSlots }) {
    const profiles = new Map();
    for (const { fixtureId, universe, channel, channelName } of channels) {
        if (!channelName || channel < 1 || channel > 512) continue;
        if (!profiles.has(fixtureId)) {
            profiles.set(fixtureId, {
                universe, channels: new Map(), banks: new Map(), wheelSlots: wheelSlots[fixtureId] ?? {}
            });
        }
        const profile = profiles.get(fixtureId);
        const name = channelName.trim().toLowerCase().replace(/[_-]+/g, ' ');
        profile.channels.set(name, channel - 1);
        const [component, ...parts] = name.split('.');
        const color = RGBW.get(component);
        if (color) {
            const bank = parts.join('.');
            if (!profile.banks.has(bank)) profile.banks.set(bank, {});
            profile.banks.get(bank)[color] = channel - 1;
        }
    }
    return profiles;
}

export function decodeLiveFrame(universes) {
    return universes.map(universe => Uint8Array.from(atob(universe), byte => byte.charCodeAt(0)));
}

function fixtureState(fixture, profile, universes, laserScene) {
    if (isLaser(fixture)) {
        const laser = readLaser(fixture, universes, laserScene);
        return { ...laser, dimmer: laser.level, position: null };
    }
    const universe = universes[profile?.universe - 1];
    if (!universe) return { level: 0, dimmer: null, color: null, description: 'Sin perfil visual', position: null };
    const read = name => universe[profile.channels.get(name)];
    const dimmerByte = read('master dimmer') ?? read('dimmer');
    let dimmer = dimmerByte === undefined ? null : dimmerByte / 255;

    if (isSpider(fixture)) {
        const spider = spiderBars.map(({ bank, motor, position, colors }) => {
            const channels = profile.banks.get(bank);
            return {
                motor: read(motor) ?? read(position) ?? spiderCenter,
                levels: colors.map(color => (dimmer ?? 1) * (universe[channels?.[color]] ?? 0) / 255)
            };
        });
        const level = Math.max(...spider.flatMap(bar => bar.levels));
        return { level, dimmer: dimmer ?? level, color: null, description: '2 barras RGBW', position: null, spider };
    }

    const pan = read('pan');
    const tilt = read('tilt');
    const position = pan === undefined && tilt === undefined ? null : {
        pan: pan === undefined ? 32768 : 256 * pan + (read('pan fine') ?? 0),
        tilt: tilt === undefined ? 32768 : 256 * tilt + (read('tilt fine') ?? 0)
    };

    const wheel = read('color wheel');
    if (wheel !== undefined) {
        const slot = profile.wheelSlots[wheel];
        const strobeRate = fixture.model?.trim().toLowerCase() === 'moving head'
            ? beamStrobeRate(read('strobe') ?? read('strobo')) : 0;
        const colorDescription = slot ? `Rueda · ${slot.name}` : `Rueda · DMX ${wheel}`;
        return {
            level: dimmer ?? 0, dimmer, color: slot?.rgb ?? WHITE,
            description: strobeRate ? `${colorDescription} · Strobo` : colorDescription,
            position, strobeRate
        };
    }

    if (profile.banks.size) {
        const rgb = [0, 0, 0];
        for (const { red, green, blue, white } of profile.banks.values()) {
            const w = universe[white] ?? 0;
            [red, green, blue].forEach((channel, axis) => {
                rgb[axis] = Math.max(rgb[axis], Math.min(255, (universe[channel] ?? 0) + w));
            });
        }
        const peak = Math.max(...rgb);
        const color = peak ? rgb.map(value => Math.round(255 * value / peak)) : null;
        const strength = peak / 255;
        const level = (dimmer ?? 1) * strength;
        dimmer ??= strength;
        if (isDerby(fixture)) {
            const derbyRate = derbyRotationRate(read('gobo wheel'));
            const strobeRate = derbyStrobeRate(read('strobe') ?? read('strobo'));
            const description = ['RGBW', derbyRate ? 'Giro' : 'Fijo'];
            if (strobeRate) description.push('Strobo');
            return { level, dimmer, color, description: description.join(' · '), position, derbyRate, strobeRate };
        }
        return { level, dimmer, color, description: 'RGB / blanco', position };
    }

    return {
        level: dimmer ?? 0, dimmer, color: dimmer === null ? null : WHITE,
        description: dimmer === null ? 'Sin perfil visual' : 'Dimmer', position
    };
}

export function sampleLiveShow(fixtures, profiles, universes, laserScene) {
    const states = fixtures.map(fixture => fixtureState(fixture, profiles.get(fixture.id), universes, laserScene));
    return {
        levels: states.map(state => state.level),
        intensities: states.map(state => state.dimmer),
        colors: states.map(state => state.color),
        fixtureDescriptions: states.map(state => state.description),
        dmxPositions: states.map(state => state.position),
        spiders: states.map(state => state.spider),
        derbyRates: states.map(state => state.derbyRate),
        strobeRates: states.map(state => state.strobeRate),
        lasers: states.map(state => state.laser)
    };
}
