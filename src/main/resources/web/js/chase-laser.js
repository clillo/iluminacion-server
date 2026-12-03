const fullTurn = 2 * Math.PI;
const ring = count => Array.from({ length: count }, (_, i) => {
    const angle = fullTurn * i / count;
    return [Math.cos(angle), Math.sin(angle)];
});
const trace = (points, closed = false) => ({ points, closed });
const dots = points => ({ points, dots: true });
const line = trace([[-1, 0], [1, 0]]);
const diamond = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const wave = offset => Array.from({ length: 33 }, (_, i) => {
    const x = i / 16 - 1;
    return [x, offset + .34 * Math.sin(x * fullTurn)];
});

const shapes = {
    circle: [trace(ring(48), true)],
    diamond: [trace(diamond, true)],
    diamonds: [trace(ring(48), true), ...ring(6).map(([x, z]) =>
        trace(diamond.map(([dx, dz]) => [.67 * x + .22 * dx, .67 * z + .22 * dz]), true))],
    line: [line],
    lines: [-.48, 0, .48].map(z => trace([[-1, z], [1, z]])),
    point: [dots([[.75, 0]])],
    eight: [dots(ring(24).map(([x, z]) => [x, x * z * 1.45]))],
    four: [dots(diamond)],
    circleDots: [dots(ring(20))],
    snake: [dots(wave(0).filter((_, i) => i % 2 === 0))],
    gear: [trace(ring(40).map(([x, z], i) => {
        const radius = i % 4 < 2 ? 1 : .76;
        return [x * radius, z * radius];
    }), true)],
    wave: [trace(wave(0))],
    tripleWave: [-.55, 0, .55].map(offset => trace(wave(offset)))
};

const neutral = [137, 242, 255];
const red = [255, 53, 72];
const green = [64, 255, 135];
const blue = [63, 134, 255];
const violet = [201, 107, 255];
const yellow = [255, 228, 90];
const spectrum = [red, yellow, green, blue, violet];
const palettes = new Map([
    [11, ['rojo', [red]]], [13, ['rojo', [red]]], [14, ['rojo', [red]]],
    [17, ['verde', [green]]], [22, ['verde', [green]]], [29, ['amarillo', [yellow]]],
    [33, ['azul', [blue]]], [42, ['violeta', [violet]]], [43, ['violeta', [violet]]],
    [129, ['multicolor', spectrum]], [152, ['multicolor', spectrum]]
]);

const patterns = new Map([
    [0, ['circle', 'Círculo']],
    [10, ['diamond', 'Rombo']],
    [11, ['eight', 'Ocho de puntos', 'rotate']],
    [25, ['four', 'Cuatro puntos', 'rotate']],
    [26, ['lines', 'Líneas rectas', 'sweep']],
    [42, ['circleDots', 'Círculo de puntos', 'rotate']],
    [53, ['lines', 'Líneas giratorias', 'rotate']],
    [102, ['line', 'Línea con paneo y giro', 'pan']],
    [119, ['snake', 'Serpiente de puntos', 'ripple']],
    [126, ['line', 'Línea giratoria', 'rotate']],
    [137, ['diamonds', 'Círculo de rombos', 'rotate']],
    [146, ['gear', 'Engranaje', 'rotate']]
]);
const sceneModes = new Set([220, 221, 225]);
const scanScene = 168;
const rotatingDotsScene = 169;

export const laserPreview = { paths: shapes.circle, colors: [neutral] };

export function isLaser(fixture) {
    return fixture.model?.trim().toLowerCase() === 'laser';
}

function fixtureChannels(fixture, universes) {
    const start = fixture.address - 1;
    const universe = universes[fixture.universe - 1];
    if (!universe || start < 0 || start + 12 >= universe.length) return [];
    return universe.subarray(start, start + 13);
}

export function needsLaserScene(fixtures, universes) {
    return fixtures.some(fixture => {
        if (!isLaser(fixture)) return false;
        const channels = fixtureChannels(fixture, universes);
        return sceneModes.has(channels[0]) && channels[3] === 136;
    });
}

export function activeLaserScene(shows) {
    const matches = shows.filter(show => show.executing && (show.id === scanScene || show.id === rotatingDotsScene));
    return matches.length === 1 ? matches[0].id : undefined;
}

export function readLaser(fixture, universes, activeScene) {
    // El perfil del proyecto numera los canales sin nombre. Los valores vienen de las escenas Laser.
    const channels = fixtureChannels(fixture, universes);
    const mode = channels[0];
    if (!mode) return { level: 0, description: 'Láser · Apagado' };
    if (!sceneModes.has(mode)) return { level: 0, description: `Láser · Modo DMX ${mode}` };

    const selector = channels[3];
    let pattern = patterns.get(selector);
    if (selector === 13) pattern = channels[9] ? ['line', 'Línea oscilante', 'sweep'] : ['line', 'Línea'];
    if (selector === 59) pattern = channels[11] ? ['point', 'Punto giratorio', 'rotate'] : ['lines', 'Líneas giratorias', 'rotate'];
    if (selector === 75) pattern = channels[9] === 150 ? ['tripleWave', 'Onda triple', 'ripple'] : ['wave', 'Onda', 'ripple'];
    if (selector === 136) pattern = activeScene === scanScene
        ? ['line', 'Línea de escaneo', 'scan'] : ['circleDots', 'Círculo de puntos', 'rotate'];
    if (!pattern) return { level: 0, description: `Láser · Figura DMX ${selector}` };

    const [shape, name, motion] = pattern;
    const [suffix, colors] = palettes.get(channels[12]) ?? ['', [neutral]];
    return {
        level: 1, color: colors[0], laser: { paths: shapes[shape], colors, motion },
        description: suffix ? `${name} · ${suffix}` : name
    };
}
