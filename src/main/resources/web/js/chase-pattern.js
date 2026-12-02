// Intensidades normalizadas para una fase expresada en beats, independientes del reloj y la salida.
export function sampleChase(beat, fixtureCount) {
    const step = Math.floor(beat);
    const phase = beat - step;
    if (fixtureCount < 2) {
        return { step, phase, from: 0, to: 0, incoming: 0 };
    }

    const last = fixtureCount - 1;
    const period = 2 * last;
    const indexAt = index => last - Math.abs(last - index % period);
    return { step, phase, from: indexAt(step), to: indexAt(step + 1), incoming: phase };
}

export function sampleDownbeatAccent(beat) {
    const step = Math.floor(beat);
    const phase = beat - step;
    const beatsPerBar = 4;
    const beatInBar = step % beatsPerBar;
    const base = .25;
    const remaining = beatInBar === 0 ? Math.max(0, 1 - phase / .5) : 0;
    const envelope = remaining * remaining * (3 - 2 * remaining);

    return {
        phase,
        bar: Math.floor(step / beatsPerBar) + 1,
        beatInBar: beatInBar + 1,
        level: base + (1 - base) * envelope
    };
}

export function sampleMirrorSweep(beat, fixtureCount) {
    const beatsPerCycle = 8;
    const cycleBeat = beat % beatsPerCycle;
    // Una sinusoide desplazada empieza cerrada y evita saltos en ambos extremos.
    const opening = .5 - .5 * Math.cos(cycleBeat * 2 * Math.PI / beatsPerCycle);
    const pan = -38 + 58 * opening;
    const center = (fixtureCount - 1) / 2;

    return {
        phase: beat - Math.floor(beat),
        beatInCycle: Math.floor(cycleBeat) + 1,
        opening: cycleBeat < beatsPerCycle / 2,
        level: .7,
        panAngles: Array.from({ length: fixtureCount }, (_, index) =>
            index === center ? 0 : Math.sign(index - center) * pan)
    };
}

export function sampleFanOpening(beat, fixtureCount) {
    const duration = 4;
    const elapsed = Math.max(0, beat);
    const progress = Math.min(1, elapsed / duration);
    const last = fixtureCount - 1;
    return {
        progress,
        complete: progress === 1,
        beatInOpening: Math.min(Math.floor(elapsed) + 1, duration),
        level: .7,
        floorTargets: Array.from({ length: fixtureCount }, (_, index) => {
            const side = last > 0 ? 2 * index / last - 1 : 0;
            const startX = .9 * side;
            const endX = 8.2 * side;
            return { x: startX + (endX - startX) * progress, z: 1.55 };
        })
    };
}

const palettes = [
    { name: 'Azul / cian', colors: [[48, 111, 255], [59, 230, 249]] },
    { name: 'Magenta / ámbar', colors: [[235, 67, 210], [255, 174, 56]] }
];

export function samplePaletteChange(beat, fixtureModes) {
    const blockLength = 16;
    const block = Math.floor(beat / blockLength);
    const blockBeat = beat % blockLength;
    const palette = palettes[block % palettes.length];
    const previous = palettes[(block - 1 + palettes.length) % palettes.length];
    const brightness = .7;
    const dip = .5;
    const wheelLevel = brightness * Math.min(1, block > 0 ? blockBeat / dip : 1,
        (blockLength - blockBeat) / dip);
    const rgbMix = block > 0 ? Math.min(1, blockBeat) : 1;
    const blended = rgbMix === 1 ? palette.colors : palette.colors.map((color, slot) =>
        color.map((channel, index) => {
            const start = previous.colors[slot][index];
            return Math.round(start + (channel - start) * rgbMix);
        }));

    return {
        phase: beat - Math.floor(beat),
        beatInBlock: Math.floor(blockBeat) + 1,
        paletteName: palette.name,
        levels: fixtureModes.map(mode => mode === 'wheel' ? wheelLevel : brightness),
        colors: fixtureModes.map((mode, index) => {
            const colors = mode === 'wheel' ? palette.colors : blended;
            return colors[index % colors.length];
        })
    };
}
