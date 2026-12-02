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
