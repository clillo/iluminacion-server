// Cadencias de pantalla. Los perfiles DMX indican el orden de las velocidades, sin frecuencias calibradas.
export function derbyStrobeRate(value = 0) {
    return value > 0 ? .85 + 1.9 * (value - 1) / 254 : 0;
}

export function beamStrobeRate(value = 0) {
    if (value === 0) return 0;
    // Las escenas Beam usan 20 para lento, 40 para medio y 130 para rápido.
    if (value < 40) return .85 + .8 * (value - 1) / 39;
    return 1.65 + 1.1 * Math.min(1, (value - 40) / 90);
}

export function strobeVisible(rate, seconds) {
    return rate === 0 || (seconds * rate) % 1 < .34;
}
