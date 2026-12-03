export const derbyPreviewRate = 1.5;

export function isDerby(fixture) {
    return fixture.model?.trim().toLowerCase() === 'derby';
}

export function derbyRotationRate(wheel = 0) {
    // Las escenas Derby usan 0 para fijo, 128 para giro y 190 para giro rápido.
    if (wheel < 128) return 0;
    return derbyPreviewRate + 2.5 * Math.min(1, (wheel - 128) / (190 - 128));
}
