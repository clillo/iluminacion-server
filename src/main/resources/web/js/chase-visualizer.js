import { sampleChase } from './chase-pattern.js';
import { ChaseStage } from './chase-stage.js';

const stage = new ChaseStage(document.getElementById('chaseStage'));
const groupSelect = document.getElementById('chaseGroup');
const bpmInput = document.getElementById('chaseBpm');
const slowerButton = document.getElementById('slowerBpm');
const fasterButton = document.getElementById('fasterBpm');
const autoButton = document.getElementById('autoChase');
const status = document.getElementById('chaseStatus');
const beatLabel = document.getElementById('chaseBeat');
const directionLabel = document.getElementById('chaseDirection');
const progress = document.getElementById('beatProgress');
const fixtureList = document.getElementById('chaseFixtures');

const minBpm = Number(bpmInput.min);
const maxBpm = Number(bpmInput.max);
const fixtureGroups = [];
let fixtures = [];
let meters = [];
let levels = [];
let bpm = Number(bpmInput.value);
let running = false;
let frameId;
let anchorTime = 0;
let anchorBeat = 0;

function beatAt(time) {
    return anchorBeat + Math.max(0, time - anchorTime) * bpm / 60000;
}

function setBpm(value) {
    if (running && value !== bpm) {
        const now = performance.now();
        anchorBeat = beatAt(now);
        anchorTime = now;
    }
    bpm = value;
    slowerButton.disabled = bpm <= minBpm;
    fasterButton.disabled = bpm >= maxBpm;
}

bpmInput.addEventListener('input', () => {
    const value = bpmInput.valueAsNumber;
    if (Number.isInteger(value) && value >= minBpm && value <= maxBpm) setBpm(value);
});
bpmInput.addEventListener('change', () => {
    const value = bpmInput.valueAsNumber;
    if (Number.isFinite(value)) setBpm(Math.max(minBpm, Math.min(maxBpm, Math.round(value))));
    bpmInput.value = bpm;
});

for (const [button, step] of [[slowerButton, -1], [fasterButton, 1]]) {
    button.addEventListener('click', () => {
        setBpm(Math.max(minBpm, Math.min(maxBpm, bpm + step)));
        bpmInput.value = bpm;
    });
}

function describeUi(sample) {
    const beat = sample ? `Beat ${sample.step + 1}` : 'Beat —';
    const direction = fixtures.length === 1 ? 'Un fixture' :
        sample && sample.to < sample.from ? 'Derecha a izquierda' : 'Izquierda a derecha';

    if (beatLabel.textContent !== beat) beatLabel.textContent = beat;
    if (directionLabel.textContent !== direction) directionLabel.textContent = direction;
    progress.style.transform = `scaleX(${sample?.phase ?? 0})`;

    meters.forEach(({ row, value, fill }, index) => {
        const level = levels[index];
        const percent = Math.round(level * 100);
        const percentLabel = `${percent}%`;
        if (value.textContent === percentLabel) return;
        row.classList.toggle('is-lit', percent > 0);
        value.textContent = percentLabel;
        fill.style.transform = `scaleX(${percent / 100})`;
    });
}

function render(sample) {
    levels.fill(0);
    if (sample) {
        levels[sample.from] = 1 - sample.incoming;
        levels[sample.to] += sample.incoming;
    }
    stage.render(levels);
    describeUi(sample);
}

function drawFrame(time) {
    render(sampleChase(beatAt(time), fixtures.length));
    frameId = requestAnimationFrame(drawFrame);
}

function setRunning(next) {
    if (next === running) return;
    running = next;
    autoButton.setAttribute('aria-pressed', String(running));
    status.textContent = running ? 'En marcha' : 'Detenido';

    if (running) {
        anchorTime = performance.now();
        anchorBeat = 0;
        drawFrame(anchorTime);
    } else {
        cancelAnimationFrame(frameId);
        render(null);
    }
}

autoButton.addEventListener('click', () => setRunning(!running));

function renderMeters() {
    const fragment = document.createDocumentFragment();
    meters = fixtures.map(fixture => {
        const row = document.createElement('li');
        row.className = 'fixture-level';

        const metadata = document.createElement('div');
        metadata.className = 'fixture-metadata';
        const name = document.createElement('span');
        name.className = 'fixture-name';
        name.textContent = fixture.name || `Fixture #${fixture.id}`;
        const value = document.createElement('span');
        value.className = 'fixture-percent';
        value.textContent = '0%';
        metadata.append(name, value);

        const bar = document.createElement('span');
        bar.className = 'fixture-meter';
        bar.setAttribute('aria-hidden', 'true');
        const fill = document.createElement('span');
        fill.className = 'fixture-fill';
        bar.append(fill);
        row.append(metadata, bar);
        fragment.append(row);
        return { row, value, fill };
    });
    fixtureList.replaceChildren(fragment);
}

function selectGroup() {
    fixtures = fixtureGroups[Number(groupSelect.value)].fixtures;
    levels = new Array(fixtures.length).fill(0);
    renderMeters();
    stage.setFixtures(fixtures.length);
    if (running) {
        anchorTime = performance.now();
        anchorBeat = 0;
        render(sampleChase(0, fixtures.length));
    } else {
        render(null);
    }
}

groupSelect.addEventListener('change', selectGroup);

async function loadFixtures() {
    try {
        const response = await fetch('/api/fixtures');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const configuration = await response.json();
        const active = configuration.fixtures.filter(fixture => fixture.activo !== false)
            .sort((a, b) => a.universe - b.universe || a.address - b.address || a.id - b.id);
        if (!active.length) {
            groupSelect.replaceChildren(new Option('Sin fixtures activos', ''));
            status.textContent = 'No hay fixtures activos en la configuración.';
            return;
        }

        const byModel = new Map();
        for (const fixture of active) {
            if (!fixture.model) continue;
            if (!byModel.has(fixture.model)) byModel.set(fixture.model, []);
            byModel.get(fixture.model).push(fixture);
        }
        fixtureGroups.push({ name: 'Todos los activos', fixtures: active });
        for (const [name, members] of byModel) {
            fixtureGroups.push({ name, fixtures: members });
        }
        groupSelect.replaceChildren(...fixtureGroups.map((group, index) =>
            new Option(`${group.name} · ${group.fixtures.length}`, index)));
        const firstGroup = fixtureGroups.findIndex((group, index) => index > 0 && group.fixtures.length > 1);
        groupSelect.value = String(Math.max(0, firstGroup));
        groupSelect.disabled = false;
        autoButton.disabled = false;
        status.textContent = 'Preparado';
        selectGroup();
    } catch (error) {
        groupSelect.replaceChildren(new Option('Fixtures no disponibles', ''));
        status.textContent = 'No se pudieron cargar los fixtures.';
        console.error('Error cargando fixtures del visualizador:', error);
    }
}

loadFixtures();
