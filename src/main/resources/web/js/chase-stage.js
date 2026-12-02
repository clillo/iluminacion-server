const EMITTER_Z = -1.73;
const FLOOR_THROW = 3.44;
const MAX_DMX_16_BIT = 65535;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subtract = (a, b) => a.map((value, axis) => value - b[axis]);
const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
];
const normalize = vector => {
    const length = Math.hypot(...vector);
    return vector.map(value => value / length);
};

function perspective(width, height, zoom) {
    const camera = [4.3, 5.4, 15.5];
    const forward = normalize(subtract([0, 1.95, 0], camera));
    const right = normalize(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const focalLength = Math.min(width * .91, height * 1.92) * zoom;

    return point => {
        const offset = subtract(point, camera);
        const depth = dot(offset, forward);
        return {
            x: width / 2 + focalLength * dot(offset, right) / depth,
            y: height * .48 - focalLength * dot(offset, up) / depth,
            depth
        };
    };
}

function path(context, points, closed = true) {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) context.lineTo(point.x, point.y);
    if (closed) context.closePath();
}

function line(context, project, a, b) {
    path(context, [project(a), project(b)], false);
    context.stroke();
}

function box(context, project, lower, upper, colors) {
    const [x0, y0, z0] = lower;
    const [x1, y1, z1] = upper;
    const points = [
        [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
        [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]
    ].map(project);
    const faces = [[0, 1, 2, 3], [4, 5, 6, 7], [1, 5, 6, 2], [0, 4, 7, 3],
        [3, 2, 6, 7], [0, 1, 5, 4]];
    const projectedFaces = faces.map((indices, index) => {
        const polygon = indices.map(vertex => points[vertex]);
        return { polygon, fill: colors[index], depth: polygon.reduce((total, point) => total + point.depth, 0) };
    }).sort((a, b) => b.depth - a.depth);

    for (const face of projectedFaces) {
        path(context, face.polygon);
        context.fillStyle = face.fill;
        context.fill();
        context.stroke();
    }
}

function ellipseOnFloor(project, x, z, radius) {
    return Array.from({ length: 24 }, (_, index) => {
        const angle = index * Math.PI / 12;
        return project([x + radius * Math.cos(angle), .025, z + radius * 1.17 * Math.sin(angle)]);
    });
}

function drawStage(context, width, height, project, lamps) {
    const background = context.createLinearGradient(0, 0, 0, height);
    background.addColorStop(0, '#11181e');
    background.addColorStop(.57, '#17232b');
    background.addColorStop(1, '#0f161a');
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);

    context.lineWidth = 1;
    context.strokeStyle = '#34485260';
    for (let x = -12; x <= 12; x += 2) line(context, project, [x, -.28, -7], [x, -.28, 7]);
    for (let z = -7; z <= 7; z += 2) line(context, project, [-12, -.28, z], [12, -.28, z]);

    context.strokeStyle = '#344650';
    box(context, project, [-8.5, -.25, -3.45], [8.5, 0, 3.25],
        ['#162128', '#1b2830', '#1d2d36', '#1d2d36', '#23323a', '#131c22']);

    context.strokeStyle = '#374d57';
    for (let x = -8; x < 9; x += 2) line(context, project, [x, .01, -3.43], [x, .01, 3.22]);
    for (let z = -3; z <= 3; z += 1) line(context, project, [-8.48, .01, z], [8.48, .01, z]);

    context.strokeStyle = '#50616c';
    const rail = ['#26343d', '#34444e', '#233039', '#233039', '#455764', '#18242b'];
    for (const x of [-8.05, 8.05]) {
        box(context, project, [x - .09, 0, -2.2], [x + .09, 4.3, -2.02], rail);
    }
    box(context, project, [-8.33, 4.14, -2.24], [8.33, 4.46, -1.97], rail);
    context.strokeStyle = '#7e929d';
    for (let index = 0; index < 22; index++) {
        const x = -8.15 + index * .74;
        const y = index % 2 === 0 ? 4.18 : 4.42;
        line(context, project, [x, y, -1.96], [x + .74, 8.60 - y, -1.96]);
    }

    for (const lamp of [...lamps].reverse()) {
        const { x, halfWidth, emitter } = lamp;
        context.strokeStyle = '#51616c';
        box(context, project, [x - halfWidth, 3.67, -2.19], [x + halfWidth, 4.10, -1.76],
            ['#22303a', '#1b272f', '#263640', '#263640', '#465865', '#1b272f']);
        context.beginPath();
        context.arc(emitter.x, emitter.y, lamp.lensRadius, 0, Math.PI * 2);
        context.fillStyle = '#62727b';
        context.fill();
        context.stroke();
    }
}

function drawBeam(context, lamp, aim, level, rgb) {
    const { emitter, lensRadius, hue } = lamp;
    const { spot, outline, spread, radius } = aim;
    const color = rgb
        ? alpha => `rgba(${rgb.join(', ')}, ${(alpha * level).toFixed(4)})`
        : alpha => `hsla(${hue}, 100%, 82%, ${(alpha * level).toFixed(4)})`;

    const light = context.createRadialGradient(spot.x, spot.y, 0, spot.x, spot.y, radius);
    light.addColorStop(0, color(.9));
    light.addColorStop(.53, color(.52));
    light.addColorStop(1, color(0));
    path(context, outline);
    context.fillStyle = light;
    context.fill();

    const haze = context.createLinearGradient(emitter.x, emitter.y, spot.x, spot.y);
    haze.addColorStop(0, color(.92));
    haze.addColorStop(.36, color(.28));
    haze.addColorStop(.84, color(.12));
    haze.addColorStop(1, color(.03));
    const [left, right] = spread;
    path(context, [
        { x: emitter.x - lensRadius * .7, y: emitter.y }, left, right,
        { x: emitter.x + lensRadius * .7, y: emitter.y }
    ]);
    context.fillStyle = haze;
    context.fill();

    const glow = context.createRadialGradient(emitter.x, emitter.y, 0, emitter.x, emitter.y, lensRadius * 4.5);
    glow.addColorStop(0, color(1));
    glow.addColorStop(.27, color(.84));
    glow.addColorStop(1, color(0));
    context.fillStyle = glow;
    context.fillRect(emitter.x - lensRadius * 4.5, emitter.y - lensRadius * 4.5, lensRadius * 9, lensRadius * 9);
}

function projectBeamAim(project, targetX, targetZ, spotRadius) {
    const spot = project([targetX, .025, targetZ]);
    const outline = ellipseOnFloor(project, targetX, targetZ, spotRadius);
    let left = outline[0];
    let right = outline[0];
    let radius = 1;
    for (const point of outline) {
        if (point.x < left.x) left = point;
        if (point.x > right.x) right = point;
        radius = Math.max(radius, Math.hypot(point.x - spot.x, point.y - spot.y));
    }
    return { spot, outline, radius, spread: [left, right] };
}

function mapDmxToFloor(lamp, { pan, tilt }) {
    const horizontal = Math.max(0, Math.min(MAX_DMX_16_BIT, pan)) / MAX_DMX_16_BIT;
    const depth = Math.max(0, Math.min(MAX_DMX_16_BIT, tilt)) / MAX_DMX_16_BIT;
    return { x: lamp.x * .55 + (horizontal - .5) * 8.4, z: -2.65 + depth * 5.4 };
}

function createLamps(project, count, fixtureRoles) {
    const spacing = 15 / Math.max(1, count - 1);
    const halfWidth = Math.min(.39, spacing * .33);
    const beamRadius = Math.min(.81, spacing * .46);
    return Array.from({ length: count }, (_, index) => {
        const x = count === 1 ? 0 : -7.5 + index * spacing;
        const emitter = project([x, 3.73, EMITTER_Z]);
        const lensEdge = project([x + halfWidth * .45, 3.73, EMITTER_Z]);
        const spotRadius = fixtureRoles[index] === 'wash' ? 2.3 * beamRadius : beamRadius;
        return {
            x, halfWidth, emitter, spotRadius,
            aim: projectBeamAim(project, x, EMITTER_Z + FLOOR_THROW, spotRadius),
            lensRadius: Math.max(2.25, Math.abs(lensEdge.x - emitter.x)),
            hue: index % 2 === 0 ? 81 : 198
        };
    });
}

export class ChaseStage {
    constructor(canvas) {
        this.canvas = canvas;
        this.context = canvas.getContext('2d');
        this.backdrop = document.createElement('canvas');
        this.fixtureCount = 0;
        this.fixtureRoles = [];
        this.zoom = 1;
        this.lamps = [];
        this.levels = [];
        this.pose = {};
        this.width = 0;
        this.height = 0;
        this.density = 0;
        new ResizeObserver(() => this.resize()).observe(canvas);
    }

    setFixtures(count, zoom = 1, fixtureRoles = []) {
        this.fixtureCount = count;
        this.fixtureRoles = fixtureRoles;
        this.zoom = zoom;
        this.levels = [];
        this.pose = {};
        this.resize(true);
    }

    resize(force = false) {
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        const density = Math.min(window.devicePixelRatio || 1, 2);
        if (!this.context || !width || !height ||
            (!force && width === this.width && height === this.height && density === this.density)) return;

        this.width = width;
        this.height = height;
        this.density = density;
        this.backdrop.width = this.canvas.width = Math.round(width * density);
        this.backdrop.height = this.canvas.height = Math.round(height * density);
        this.project = perspective(width, height, this.zoom);
        this.lamps = createLamps(this.project, this.fixtureCount, this.fixtureRoles);
        const background = this.backdrop.getContext('2d');
        background.scale(density, density);
        drawStage(background, width, height, this.project, this.lamps);
        this.render(this.levels, this.pose);
    }

    render(levels, pose = {}) {
        this.levels = levels;
        this.pose = pose;
        if (!this.context || !this.width) return;

        this.context.setTransform(1, 0, 0, 1, 0, 0);
        this.context.drawImage(this.backdrop, 0, 0);
        this.context.setTransform(this.density, 0, 0, this.density, 0, 0);
        this.lamps.forEach((lamp, index) => {
            if (!(levels[index] > 0)) return;
            let aim = lamp.aim;
            const dmx = pose.dmxPositions?.[index];
            const target = dmx ? mapDmxToFloor(lamp, dmx) : pose.floorTargets?.[index];
            const panDegrees = pose.panAngles?.[index];
            if (target) {
                aim = projectBeamAim(this.project, target.x, target.z, lamp.spotRadius);
            } else if (panDegrees) {
                const pan = panDegrees * Math.PI / 180;
                aim = projectBeamAim(this.project, lamp.x + FLOOR_THROW * Math.sin(pan),
                    EMITTER_Z + FLOOR_THROW * Math.cos(pan), lamp.spotRadius);
            }
            drawBeam(this.context, lamp, aim, levels[index], pose.colors?.[index]);
        });
    }
}
