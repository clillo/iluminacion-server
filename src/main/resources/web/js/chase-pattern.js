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

export function sampleDownbeatAccent(beat, base = .25) {
    const step = Math.floor(beat);
    const phase = beat - step;
    const beatsPerBar = 4;
    const beatInBar = step % beatsPerBar;
    const remaining = beatInBar === 0 ? Math.max(0, 1 - phase / .5) : 0;
    const envelope = remaining * remaining * (3 - 2 * remaining);

    return {
        phase,
        bar: Math.floor(step / beatsPerBar) + 1,
        beatInBar: beatInBar + 1,
        level: base + (1 - base) * envelope
    };
}

function mirrorOpening(beat, cycleLength) {
    return .5 - .5 * Math.cos(beat * 2 * Math.PI / cycleLength);
}

export function sampleMirrorSweep(beat, fixtureCount) {
    const beatsPerCycle = 8;
    const cycleBeat = beat % beatsPerCycle;
    // Una sinusoide desplazada empieza cerrada y evita saltos en ambos extremos.
    const opening = mirrorOpening(cycleBeat, beatsPerCycle);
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

function fanTarget(index, last, progress) {
    const side = last > 0 ? 2 * index / last - 1 : 0;
    const startX = .9 * side;
    const endX = 8.2 * side;
    return { x: startX + (endX - startX) * progress, z: 1.55 };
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
        floorTargets: Array.from({ length: fixtureCount }, (_, index) => fanTarget(index, last, progress))
    };
}

const palettes = [
    { name: 'Azul / cian', colors: [[48, 111, 255], [59, 230, 249]] },
    { name: 'Magenta / ámbar', colors: [[235, 67, 210], [255, 174, 56]] }
];

function blendColors(from, to, mix) {
    if (mix === 0) return from;
    if (mix === 1) return to;
    return to.map((color, slot) => color.map((channel, index) => {
        const start = from[slot][index];
        return Math.round(start + (channel - start) * mix);
    }));
}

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
    const blended = blendColors(previous.colors, palette.colors, rgbMix);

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

export function show32FixtureRole(fixture) {
    const model = fixture.model?.trim().toLowerCase() ?? '';
    if (model === 'rgbw' || /\b(wash|bee eye)\b/.test(model)) return 'wash';
    return fixture.type === 'robotic' ? 'head' : null;
}

export function createShow32Rig(roles) {
    const washCount = roles.filter(role => role === 'wash').length;
    const groupSize = Math.max(2, Math.ceil(washCount / 7));
    let washIndex = 0;
    let headIndex = 0;
    const fixtures = roles.map(role => {
        if (role === 'head') return { role, index: headIndex++ };
        const index = washIndex++;
        return { role, index, group: Math.floor(index / groupSize) };
    });
    return { fixtures, headCount: headIndex, washGroupCount: Math.ceil(washCount / groupSize) };
}

const beatsPerShow = 32;
const beatsPerSection = 8;
const washBase = .35;
const headColor = [222, 235, 255];

function smoothStep(value) {
    return value * value * (3 - 2 * value);
}

export function sampleShow32(beat, rig, cue) {
    const cycle = Math.floor(beat / beatsPerShow);
    const showBeat = beat % beatsPerShow;
    const section = Math.floor(showBeat / beatsPerSection);
    const sectionBeat = showBeat % beatsPerSection;
    const warmMix = Math.max(0, Math.min(1, (showBeat - 16) / 4, beatsPerShow - showBeat));
    const washColors = blendColors(palettes[0].colors, palettes[1].colors, warmMix);

    let opening;
    if (section < 2) opening = .65 * mirrorOpening(showBeat, 16);
    else if (section === 2) opening = Math.min(1, sectionBeat / 4);
    else opening = 1 - smoothStep(sectionBeat / beatsPerSection);

    const chasing = section === 1 || section === 3;
    const lastGroup = rig.washGroupCount - 1;
    const travel = lastGroup * Math.min(1, sectionBeat / 6);
    const cursor = section === 3 ? lastGroup - travel : travel;
    const chaseGain = smoothStep(Math.min(1, sectionBeat * 2, beatsPerSection - sectionBeat));
    const chasePeak = cycle % 2 === 0 ? .9 : .8;
    const washLevel = section === 0 ? sampleDownbeatAccent(showBeat, washBase).level : washBase;
    const isBreak = cue?.mode === 'break';
    const isDrop = cue?.mode === 'drop';
    const cueAge = cue ? Math.max(0, beat - cue.startBeat) : 0;
    const cueMix = cue ? smoothStep(Math.min(1, cueAge / .25)) *
        smoothStep(Math.max(0, Math.min(1, (cue.autoAt - beat) / .5))) : 0;
    const dropChase = isDrop && sampleChase(cueAge * 2, rig.washGroupCount);
    const showOpening = isBreak ? interpolate(opening, opening * .28, cueMix) :
        isDrop ? interpolate(opening, 1, cueMix) : opening;

    return {
        phase: beat - Math.floor(beat),
        beatInShow: Math.floor(showBeat) + 1,
        section,
        loop: cycle + 1,
        levels: rig.fixtures.map(fixture => {
            if (fixture.role === 'head') return isDrop ? interpolate(.7, .95, cueMix) : .7;
            const weight = chasing ? Math.max(0, 1 - Math.abs(fixture.group - cursor)) : 0;
            const base = washLevel + (chasePeak - washBase) * weight * chaseGain;
            if (isBreak) return interpolate(base, .14, cueMix);
            if (isDrop) {
                const from = fixture.group === dropChase.from ? 1 - dropChase.incoming : 0;
                const to = fixture.group === dropChase.to ? dropChase.incoming : 0;
                return interpolate(base, .55 + .45 * (from + to), cueMix);
            }
            return base;
        }),
        colors: rig.fixtures.map(fixture => fixture.role === 'head' ? headColor : washColors[fixture.index % 2]),
        floorTargets: rig.fixtures.map(fixture => fixture.role === 'head'
            ? fanTarget(fixture.index, rig.headCount - 1, showOpening) : null)
    };
}

function interpolate(from, to, mix) {
    return from + (to - from) * mix;
}

export function blendShowFrames(from, to, progress) {
    const mix = smoothStep(progress);
    return {
        ...to,
        levels: to.levels.map((level, index) => interpolate(from.levels[index], level, mix)),
        floorTargets: to.floorTargets.map((target, index) => target && {
            x: interpolate(from.floorTargets[index].x, target.x, mix),
            z: interpolate(from.floorTargets[index].z, target.z, mix)
        })
    };
}
