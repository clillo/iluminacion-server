export function sampleStoredMovement(beat, effect, tracks) {
    const loop = Math.floor(beat / effect.cycleBeats);
    const cycleBeat = beat % effect.cycleBeats;
    const progress = cycleBeat / effect.cycleBeats;

    return {
        loop: loop + 1,
        beatInCycle: Math.floor(cycleBeat) + 1,
        phase: beat - Math.floor(beat),
        level: .7,
        dmxPositions: tracks.map(positions => {
            const last = positions.length - 1;
            const point = effect.pingPong ? (1 - Math.abs(1 - progress * 2)) * last : progress * positions.length;
            const index = Math.floor(point);
            const from = positions[index];
            const to = positions[(index + 1) % positions.length];
            const mix = point - index;
            return {
                pan: from[0] + (to[0] - from[0]) * mix,
                tilt: from[1] + (to[1] - from[1]) * mix
            };
        })
    };
}
