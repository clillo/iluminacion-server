import { trussHalfWidths } from './chase-truss-layout.js?v=2';
import { sampleSpiderPreview, spiderBars, spiderCenter, spiderColors } from './chase-spider.js?v=1';
import { derbyPreviewRate } from './chase-derby.js?v=3';
import { laserPreview } from './chase-laser.js?v=1';
import { strobeVisible } from './chase-strobe.js?v=1';

const FLOOR_THROW = 3.44;
const MAX_DMX_16_BIT = 65535;
const FULL_TURN = 2 * Math.PI;
const DERBY_BEAMS = 7;
const DERBY_WHITE = [255, 255, 255];

const singleRail = [{ side: 'a', z: -2.11, facing: 1, halfWidth: trussHalfWidths.single }];
const oppositeRails = [
    { side: 'a', z: -3.75, facing: 1, halfWidth: trussHalfWidths.a, label: 'Truss A', color: '#a1d9ff' },
    { side: 'b', z: 3.75, facing: -1, halfWidth: trussHalfWidths.b, label: 'Truss B', color: '#ffd395' }
];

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

function perspective(width, height, zoom, dual) {
    const camera = dual ? [8.3, 8.3, 21] : [4.3, 5.4, 15.5];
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

function drawStage(context, width, height, project, dual) {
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
    const back = dual ? -4.55 : -3.45;
    const front = dual ? 4.55 : 3.25;
    box(context, project, [-8.5, -.25, back], [8.5, 0, front],
        ['#162128', '#1b2830', '#1d2d36', '#1d2d36', '#23323a', '#131c22']);

    context.strokeStyle = '#374d57';
    for (let x = -8; x <= 8; x += 2) line(context, project, [x, .01, back + .03], [x, .01, front - .03]);
    for (let z = Math.ceil(back); z <= Math.floor(front); z++) {
        line(context, project, [-8.48, .01, z], [8.48, .01, z]);
    }
}

function drawDerbyHousing(context, project, lamp) {
    const { x, centerZ, halfWidth } = lamp;
    box(context, project, [x - halfWidth * .58, 3.94, centerZ - .17],
        [x + halfWidth * .58, 4.13, centerZ + .17],
        ['#202a31', '#2c3942', '#202a31', '#202a31', '#48565e', '#171f25']);
    box(context, project, [x - halfWidth, 3.54, centerZ - .37], [x + halfWidth, 3.97, centerZ + .08],
        ['#1b252c', '#27353d', '#243038', '#27353d', '#435058', '#182228']);

    const point = (angle, y) => project([
        x + Math.sin(angle) * halfWidth,
        y,
        centerZ + Math.cos(angle) * .37
    ]);
    for (let panel = 0; panel < 5; panel++) {
        const left = (panel - 2.5) * .44;
        const right = left + .44;
        path(context, [point(left, 3.53), point(right, 3.53), point(right, 3.95), point(left, 3.95)]);
        context.fillStyle = '#29373f';
        context.fill();
        context.stroke();
        for (const y of [3.58, 3.76]) {
            path(context, [point(left + .065, y), point(right - .065, y),
                point(right - .065, y + .13), point(left + .065, y + .13)]);
            context.fillStyle = '#111c25';
            context.fill();
        }
    }
}

function drawTruss(context, project, truss, lamps) {
    const { z, halfWidth } = truss;
    const supportX = halfWidth - .28;
    context.strokeStyle = '#50616c';
    const rail = ['#26343d', '#34444e', '#233039', '#233039', '#455764', '#18242b'];
    for (const x of [-supportX, supportX]) {
        box(context, project, [x - .09, 0, z - .09], [x + .09, 4.3, z + .09], rail);
    }
    box(context, project, [-halfWidth, 4.14, z - .13], [halfWidth, 4.46, z + .14], rail);
    context.strokeStyle = '#7e929d';
    const front = z + .15;
    const braceEnd = halfWidth - .18;
    const segments = Math.round(2 * braceEnd / .74);
    const step = 2 * braceEnd / segments;
    for (let index = 0; index < segments; index++) {
        const x = -braceEnd + index * step;
        const y = index % 2 === 0 ? 4.18 : 4.42;
        line(context, project, [x, y, front], [x + step, 8.60 - y, front]);
    }

    for (const lamp of [...lamps].reverse()) {
        const { x, halfWidth, emitter } = lamp;
        const center = z + .12 * truss.facing;
        context.strokeStyle = '#51616c';
        if (lamp.spider) {
            box(context, project, [x - halfWidth, 3.56, center - .40], [x + halfWidth, 4.10, center + .40],
                ['#171f25', '#1b242b', '#222e36', '#222e36', '#36454e', '#161e24']);
            continue;
        }
        if (lamp.derby) {
            drawDerbyHousing(context, project, lamp);
            continue;
        }
        if (lamp.laser) {
            box(context, project, [x - halfWidth, 3.62, center - .28], [x + halfWidth, 4.04, center + .28],
                ['#202932', '#252c35', '#20272d', '#20272d', '#3a484e', '#151b22']);
            context.beginPath();
            context.arc(emitter.x, emitter.y, 2, 0, FULL_TURN);
            context.fillStyle = '#5c8188';
            context.fill();
            continue;
        }
        box(context, project, [x - halfWidth, 3.67, center - .215], [x + halfWidth, 4.10, center + .215],
            ['#22303a', '#1b272f', '#263640', '#263640', '#465865', '#1b272f']);
        context.beginPath();
        context.arc(emitter.x, emitter.y, lamp.lensRadius, 0, Math.PI * 2);
        context.fillStyle = '#62727b';
        context.fill();
        context.stroke();
    }
    if (truss.label) {
        const point = project([1.53 - halfWidth, 4.86, z]);
        context.font = '600 12px system-ui';
        const width = context.measureText(truss.label).width + 16;
        context.fillStyle = '#11191f';
        context.fillRect(point.x - width / 2, point.y - 10, width, 20);
        context.fillStyle = truss.color;
        context.textBaseline = 'middle';
        context.textAlign = 'center';
        context.fillText(truss.label, point.x, point.y);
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

function drawLaser(context, project, lamp, laser, level, seconds) {
    const { x, facing, centerZ, emitter } = lamp;
    const { paths, colors, motion } = laser;
    const depth = centerZ + facing * FLOOR_THROW;
    const center = x * .57;
    const rotation = motion === 'sweep' ? .43 * Math.sin(seconds * 1.7) :
        motion === 'rotate' || motion === 'pan' ? seconds * .82 : 0;
    const offset = motion === 'scan' || motion === 'pan' ? .68 * Math.sin(seconds * 1.65) : 0;
    const cosine = Math.cos(rotation);
    const sine = Math.sin(rotation);
    const phase = Math.floor(seconds * 1.3) % colors.length;
    const rgb = colors[phase];
    const tint = (color, alpha) => `rgba(${color.join(', ')}, ${alpha * level})`;
    const outlines = paths.map(outline => ({
        ...outline,
        points: outline.points.map(([horizontal, vertical]) => {
            const wave = motion === 'ripple' ? .20 * Math.sin(horizontal * 4 - seconds * 2.6) : 0;
            return project([
                center + 2.15 * (horizontal * cosine - vertical * sine) + offset,
                .055,
                depth + facing * (1.82 * (horizontal * sine + vertical * cosine + wave) +
                    (motion === 'scan' ? offset : 0))
            ]);
        })
    }));

    context.save();
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    for (const { points } of outlines) {
        const stride = Math.max(1, Math.ceil(points.length / 9));
        for (let i = 0; i < points.length; i += stride) {
            context.moveTo(emitter.x, emitter.y);
            context.lineTo(points[i].x, points[i].y);
        }
    }
    context.strokeStyle = tint(rgb, .21);
    context.lineWidth = .85;
    context.stroke();

    const bounds = outlines.flatMap(outline => outline.points.map(point => point.x));
    const minX = Math.min(...bounds);
    const maxX = Math.max(...bounds);
    let ink = tint(rgb, 1);
    if (colors.length > 1 && maxX > minX) {
        ink = context.createLinearGradient(minX, 0, maxX, 0);
        colors.forEach((_, index) => ink.addColorStop(index / (colors.length - 1),
            tint(colors[(phase + index) % colors.length], 1)));
    }
    for (const outline of outlines) {
        if (outline.dots) {
            outline.points.forEach((point, index) => {
                context.beginPath();
                context.arc(point.x, point.y, 4.1, 0, FULL_TURN);
                context.fillStyle = tint(colors[(phase + index) % colors.length], .22);
                context.fill();
                context.beginPath();
                context.arc(point.x, point.y, 1.9, 0, FULL_TURN);
                context.fillStyle = tint(colors[(phase + index) % colors.length], 1);
                context.fill();
            });
            continue;
        }
        path(context, outline.points, outline.closed);
        context.lineWidth = 6;
        context.strokeStyle = tint(rgb, .22);
        context.stroke();
        context.lineWidth = 2;
        context.strokeStyle = ink;
        context.stroke();
    }
    context.beginPath();
    context.arc(emitter.x, emitter.y, 2.7, 0, FULL_TURN);
    context.fillStyle = tint(rgb, 1);
    context.fill();
    context.restore();
}

function drawDerby(context, project, lamp, angle, level, color) {
    const depth = lamp.centerZ + lamp.facing * FLOOR_THROW;
    for (const [index, emitter] of lamp.emitters.entries()) {
        const phase = angle + FULL_TURN * index / lamp.emitters.length;
        const targetX = lamp.x * .78 + 2.5 * Math.cos(phase);
        const targetZ = depth + lamp.facing * 2 * Math.sin(phase);
        const aim = projectBeamAim(project, targetX, targetZ, .16);
        drawBeam(context, { emitter, lensRadius: lamp.lensRadius }, aim, level, color);
    }
}

function drawSpider(context, project, lamp, bars) {
    const { x, centerZ, facing, halfWidth } = lamp;
    const spacing = halfWidth * .43;
    for (const index of [1, 0]) {
        const { motor, levels } = bars[index];
        const side = index === 0 ? -1 : 1;
        const motorRange = motor < spiderCenter ? spiderCenter : 255 - spiderCenter;
        const sweepX = facing * side * 2.15 * (motor - spiderCenter) / motorRange;
        const throwDepth = FLOOR_THROW + side * .42;
        const yaw = Math.atan2(sweepX, throwDepth);
        const cosYaw = Math.cos(yaw);
        const sinYaw = Math.sin(yaw);
        const pivotY = index === 0 ? 3.55 : 3.80;
        const depth = centerZ + side * .31 * facing;
        const face = (horizontal, vertical) => project([
            x + horizontal * cosYaw,
            pivotY + vertical,
            depth - horizontal * sinYaw * facing
        ]);
        const rectangle = (center, width, height) => path(context, [
            face(center - width, -height), face(center + width, -height),
            face(center + width, height), face(center - width, height)
        ]);
        const lenses = spiderBars[index].colors.map((color, lens) => ({
            center: (lens - 1.5) * spacing,
            rgb: spiderColors[color],
            level: levels[lens]
        }));

        const targetZ = depth + facing * throwDepth;
        for (const { center, rgb, level } of lenses) {
            if (!(level > 0)) continue;
            const emitter = face(center, 0);
            const lensRadius = Math.max(1, Math.abs(face(center + spacing * .35, 0).x - emitter.x));
            const targetX = x + center * 1.6 + sweepX;
            const aim = projectBeamAim(project, targetX, targetZ, .14);
            drawBeam(context, { emitter, lensRadius }, aim, level, rgb);
        }

        rectangle(0, halfWidth, .122);
        context.fillStyle = '#202a30';
        context.fill();
        context.strokeStyle = '#606e78';
        context.stroke();
        for (const { center, rgb, level } of lenses) {
            rectangle(center, spacing * .40, .083);
            context.fillStyle = `rgba(${rgb.join(', ')}, ${.23 + .77 * level})`;
            context.fill();
            if (level > 0) {
                rectangle(center, spacing * .23, .024);
                context.fillStyle = `rgba(255, 255, 255, ${.56 * level})`;
                context.fill();
            }
        }
    }
}

function mapDmxToFloor(lamp, { pan, tilt }) {
    const horizontal = Math.max(0, Math.min(MAX_DMX_16_BIT, pan)) / MAX_DMX_16_BIT;
    const depth = Math.max(0, Math.min(MAX_DMX_16_BIT, tilt)) / MAX_DMX_16_BIT;
    return {
        x: lamp.x * .55 + lamp.facing * (horizontal - .5) * 8.4,
        z: lamp.facing * (-2.65 + depth * 5.4)
    };
}

function createLamps(project, placements, trusses, fixtureRoles) {
    return placements.map(({ id, side, x, spacing, spider, derby, laser }, index) => {
        const truss = trusses.find(rail => rail.side === side);
        const centerZ = truss.z + .12 * truss.facing;
        if (spider) return {
            index, side, facing: truss.facing, x, spider,
            halfWidth: Math.min(.57, spacing * .42),
            centerZ
        };
        if (derby) {
            const halfWidth = Math.min(.58, spacing * .42);
            const emitters = Array.from({ length: DERBY_BEAMS }, (_, beam) => project([
                x + (beam - (DERBY_BEAMS - 1) / 2) * halfWidth * .20,
                3.69,
                centerZ + .39
            ]));
            const lensRadius = Math.max(1, Math.abs(emitters[1].x - emitters[0].x) * .48);
            return { id, index, side, facing: truss.facing, x, centerZ, halfWidth, derby, emitters, lensRadius };
        }
        if (laser) return {
            index, side, facing: truss.facing, x, centerZ, laser,
            halfWidth: Math.min(.45, spacing * .40),
            emitter: project([x, 3.73, centerZ + .29])
        };
        const halfWidth = Math.min(.39, spacing * .33);
        const beamRadius = Math.min(.81, spacing * .46);
        const emitterZ = truss.z + .38 * truss.facing;
        const emitter = project([x, 3.73, emitterZ]);
        const lensEdge = project([x + halfWidth * .45, 3.73, emitterZ]);
        const spotRadius = fixtureRoles[index] === 'wash' ? 2.3 * beamRadius : beamRadius;
        return {
            index, side, facing: truss.facing, x, halfWidth, emitter, emitterZ, spotRadius,
            aim: projectBeamAim(project, x, emitterZ + FLOOR_THROW * truss.facing, spotRadius),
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
        this.placements = [];
        this.fixtureRoles = [];
        this.dual = true;
        this.railCanvases = oppositeRails.map(() => document.createElement('canvas'));
        this.zoom = 1;
        this.levels = [];
        this.pose = {};
        this.derbyAngles = new Map();
        this.animationFrame = null;
        this.paintedAt = 0;
        this.width = 0;
        this.height = 0;
        this.density = 0;
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.reducedMotion.addEventListener('change', () => this.paint());
        new ResizeObserver(() => this.resize()).observe(canvas);
    }

    setFixtures(placements, { zoom, roles, dual, preserveFrame }) {
        this.placements = placements;
        this.fixtureRoles = roles;
        this.dual = dual;
        this.zoom = zoom;
        if (!preserveFrame) {
            this.levels = [];
            this.pose = {};
        }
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
        this.project = perspective(width, height, this.zoom, this.dual);
        const trusses = this.dual ? oppositeRails : singleRail;
        const lamps = createLamps(this.project, this.placements, trusses, this.fixtureRoles);
        const background = this.backdrop.getContext('2d');
        background.scale(density, density);
        drawStage(background, width, height, this.project, this.dual);
        this.layers = trusses.map((truss, index) => {
            const canvas = this.railCanvases[index];
            canvas.width = this.canvas.width;
            canvas.height = this.canvas.height;
            const context = canvas.getContext('2d');
            context.scale(density, density);
            const fixtures = lamps.filter(lamp => lamp.side === truss.side);
            drawTruss(context, this.project, truss, fixtures);
            return { canvas, fixtures };
        });
        this.render(this.levels, this.pose);
    }

    render(levels, pose = {}) {
        this.levels = levels;
        this.pose = pose;
        this.paint();
    }

    paint() {
        if (!this.context || !this.width) return;

        const now = performance.now();
        const seconds = now / 1000;
        const elapsed = Math.min(100, now - this.paintedAt) / 1000;
        this.paintedAt = now;
        const { levels, pose } = this;
        const strobeRates = this.reducedMotion.matches ? undefined : pose.strobeRates;
        let animated = false;
        this.context.setTransform(1, 0, 0, 1, 0, 0);
        this.context.drawImage(this.backdrop, 0, 0);
        for (const { canvas, fixtures } of this.layers) {
            this.context.setTransform(1, 0, 0, 1, 0, 0);
            this.context.drawImage(canvas, 0, 0);
            this.context.setTransform(this.density, 0, 0, this.density, 0, 0);
            for (const lamp of fixtures) {
                const { index, facing } = lamp;
                if (lamp.spider) {
                    const bars = pose.spiders?.[index] ??
                        sampleSpiderPreview(levels[index], pose.colors?.[index] ?? undefined);
                    drawSpider(this.context, this.project, lamp, bars);
                    continue;
                }
                if (!(levels[index] > 0)) continue;
                if (lamp.laser) {
                    const laser = pose.lasers?.[index] ?? laserPreview;
                    drawLaser(this.context, this.project, lamp, laser, levels[index], seconds);
                    animated ||= Boolean(laser.motion) || laser.colors.length > 1;
                    continue;
                }
                const strobeRate = strobeRates?.[index] ?? 0;
                const visible = strobeVisible(strobeRate, seconds);
                animated ||= strobeRate !== 0;
                if (lamp.derby) {
                    const rate = pose.derbyRates?.[index] ?? derbyPreviewRate;
                    const previous = this.derbyAngles.get(lamp.id) ?? lamp.id * .37;
                    const angle = (previous + rate * elapsed) % FULL_TURN;
                    this.derbyAngles.set(lamp.id, angle);
                    if (visible) {
                        drawDerby(this.context, this.project, lamp, angle, levels[index], pose.colors?.[index] ?? DERBY_WHITE);
                    }
                    animated ||= rate !== 0;
                    continue;
                }
                if (!visible) continue;
                let aim = lamp.aim;
                const dmx = pose.dmxPositions?.[index];
                const floor = pose.floorTargets?.[index];
                const target = dmx ? mapDmxToFloor(lamp, dmx) : floor && { x: floor.x, z: floor.z * facing };
                const panDegrees = pose.panAngles?.[index];
                if (target) {
                    aim = projectBeamAim(this.project, target.x, target.z, lamp.spotRadius);
                } else if (panDegrees) {
                    const pan = panDegrees * Math.PI / 180;
                    aim = projectBeamAim(this.project, lamp.x + FLOOR_THROW * Math.sin(pan),
                        lamp.emitterZ + FLOOR_THROW * Math.cos(pan) * facing, lamp.spotRadius);
                }
                drawBeam(this.context, lamp, aim, levels[index], pose.colors?.[index]);
            }
        }
        this.scheduleAnimation(animated);
    }

    scheduleAnimation(animated) {
        if (!animated) {
            if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
            this.animationFrame = null;
        } else if (this.animationFrame === null) {
            this.animationFrame = requestAnimationFrame(() => {
                this.animationFrame = null;
                if (performance.now() - this.paintedAt < 1000 / 30) this.scheduleAnimation(true);
                else this.paint();
            });
        }
    }
}
