import {
    sampleChase, sampleDownbeatAccent, sampleMirrorSweep, sampleFanOpening, samplePaletteChange,
    blendShowFrames, createShow32Rig, sampleShow32, show32FixtureRole
} from './chase-pattern.js?v=7';
import { ChaseStage } from './chase-stage.js?v=14';
import { TrussLayout } from './chase-truss-layout.js?v=2';
import { sampleStoredMovement } from './chase-movement.js?v=1';
import { buildLiveProfiles, decodeLiveFrame, sampleLiveShow } from './chase-live-view.js?v=6';
import { isSpider } from './chase-spider.js?v=1';
import { isDerby } from './chase-derby.js?v=3';
import { activeLaserScene, isLaser, needsLaserScene } from './chase-laser.js?v=1';

const stage = new ChaseStage(document.getElementById('chaseStage'));
const trussLayout = new TrussLayout(document.getElementById('trussLayout'), () => updateStageMount(true));
const patternSelect = document.getElementById('chasePattern');
const savedEffectField = document.getElementById('savedEffectField');
const savedEffectSelect = document.getElementById('savedEffect');
const title = document.getElementById('chaseTitle');
const patternHint = document.getElementById('patternHint');
const groupSelect = document.getElementById('chaseGroup');
const outputSelect = document.getElementById('chaseOutput');
const artNetOption = outputSelect.querySelector('[value="artnet"]');
const outputLabel = document.getElementById('outputLabel');
const liveHint = document.getElementById('liveHint');
const clockSelect = document.getElementById('chaseClock');
const bpmInput = document.getElementById('chaseBpm');
const slowerButton = document.getElementById('slowerBpm');
const fasterButton = document.getElementById('fasterBpm');
const autoButton = document.getElementById('autoChase');
const status = document.getElementById('chaseStatus');
const beatLabel = document.getElementById('chaseBeat');
const directionLabel = document.getElementById('chaseDirection');
const progress = document.getElementById('beatProgress');
const showTimeline = document.getElementById('showTimeline');
const fixtureList = document.getElementById('chaseFixtures');

const minBpm = Number(bpmInput.min);
const maxBpm = Number(bpmInput.max);
const fixtureGroups = [];
const openLiveMonitor = new URLSearchParams(window.location.search).get('modo') === 'show';
const savedKinds = new Map([
    ['circle', 'Círculos'],
    ['line', 'Líneas de ida y vuelta'],
    ['bounce', 'Rebotes'],
    ['curve', 'Curvas']
]);
let fixtures = [];
let meters = [];
let levels = [];
let colors = [];
let colorModes;
let paletteLoading = false;
let preferredPaletteGroup;
let fixtureColorModes = [];
let showRig;
let activeShowSection;
let savedCatalog;
let savedEffect;
let savedTracks = [];
let savedRequest;
let savedStatus;
let bpm = Number(bpmInput.value);
let playbackBpm = bpm;
let liveId = null;
let heartbeatTimer;
let renewingId;
let pending = false;
let pageGeneration = 0;
let running = false;
let frameId;
let anchorTime = 0;
let anchorBeat = 0;
let musicSync;
let followSync;

function usesOs2l() {
    return clockSelect.value === 'os2l';
}

function beatAt(time) {
    return anchorBeat + Math.max(0, time - anchorTime) * playbackBpm / 60000;
}

function setBpm(value) {
    if (!liveId && running && value !== bpm) {
        const now = performance.now();
        anchorBeat = beatAt(now);
        anchorTime = now;
    }
    const changed = bpm !== value;
    bpm = value;
    if (!liveId) playbackBpm = value;
    updateBpmControls();
    if (liveId && changed) renewLiveChase();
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

function isDownbeatAccent() {
    return patternSelect.value === 'accent';
}

function isMirrorSweep() {
    return patternSelect.value === 'mirror';
}

function isFanOpening() {
    return patternSelect.value === 'fan';
}

function isPaletteChange() {
    return patternSelect.value === 'palette';
}

function isShow32() {
    return patternSelect.value === 'show32';
}

function usesSavedEffect() {
    return patternSelect.value === 'saved';
}

function followsLiveShow() {
    return patternSelect.value === 'follow';
}

function usesMovingHeads() {
    return isMirrorSweep() || isFanOpening();
}

function describeUi(sample) {
    const mirrored = isMirrorSweep();
    let beat = 'Beat —';
    let direction;
    if (followsLiveShow()) {
        beat = '';
        direction = '';
    } else if (isDownbeatAccent()) {
        direction = sample ? `Compás ${sample.bar}` : '4/4';
        if (sample) beat = `Beat ${sample.beatInBar}/4`;
    } else if (mirrored) {
        direction = sample ? (sample.opening ? 'Abriendo' : 'Cerrando') : 'Ciclo de 8 beats';
        if (sample) beat = `Beat ${sample.beatInCycle}/8`;
    } else if (isFanOpening()) {
        direction = sample ? (sample.complete ? 'Abierto' : 'Abriendo') : 'Apertura de 4 beats';
        if (sample) beat = `Beat ${sample.beatInOpening}/4`;
    } else if (isPaletteChange()) {
        direction = sample?.paletteName ?? 'Bloques de 16 beats';
        if (sample) beat = `Beat ${sample.beatInBlock}/16`;
    } else if (isShow32()) {
        direction = sample ? `Vuelta ${sample.loop}` : 'Ciclo de 32 beats';
        if (sample) beat = `Beat ${sample.beatInShow}/32`;
    } else if (usesSavedEffect()) {
        const duration = savedEffect?.cycleBeats;
        direction = duration ? (sample ? `Vuelta ${sample.loop}` : `Ciclo de ${duration} beats`) : '';
        if (sample) beat = `Beat ${sample.beatInCycle}/${duration}`;
    } else {
        const backwards = sample && sample.to < sample.from;
        if (fixtures.length === 1) direction = 'Un fixture';
        else if (trussLayout.dual) direction = backwards ? 'Orden inverso' : 'Orden de fixtures';
        else direction = backwards ? 'Derecha a izquierda' : 'Izquierda a derecha';
        if (sample) beat = `Beat ${sample.step + 1}`;
    }

    if (beatLabel.textContent !== beat) beatLabel.textContent = beat;
    if (directionLabel.textContent !== direction) directionLabel.textContent = direction;
    progress.style.transform = `scaleX(${sample?.progress ?? sample?.phase ?? 0})`;
    const section = sample?.section;
    if (section !== activeShowSection) {
        showTimeline.children[activeShowSection]?.removeAttribute('aria-current');
        showTimeline.children[section]?.setAttribute('aria-current', 'step');
        activeShowSection = section;
    }

    meters.forEach(({ row, value, fill, pan, swatch, description }, index) => {
        const angle = sample?.panAngles?.[index];
        const dmx = sample?.dmxPositions?.[index];
        const spider = sample?.spiders?.[index];
        pan.hidden = !(mirrored || dmx || spider);
        if (spider) {
            const label = `Motor I ${spider[0].motor} · Motor D ${spider[1].motor}`;
            if (pan.textContent !== label) pan.textContent = label;
        } else if (dmx) {
            const label = `Pan ${Math.round(dmx.pan)} · Tilt ${Math.round(dmx.tilt)}`;
            if (pan.textContent !== label) pan.textContent = label;
        } else if (mirrored) {
            const degrees = Math.round(angle ?? 0);
            const sign = degrees < 0 ? '−' : degrees > 0 ? '+' : '';
            const label = angle === undefined ? 'Pan —' : `Pan ${sign}${Math.abs(degrees)}°`;
            if (pan.textContent !== label) pan.textContent = label;
        }
        const level = followsLiveShow() ? sample?.intensities?.[index] : levels[index];
        if (swatch) {
            const color = sample?.colors?.[index];
            const background = color ? `rgb(${color.join(', ')})` : '';
            if (swatch.style.backgroundColor !== background) swatch.style.backgroundColor = background;
            const palette = sample?.lasers?.[index]?.colors;
            const spectrum = palette?.length > 1
                ? `linear-gradient(90deg, ${palette.map(rgb => `rgb(${rgb.join(', ')})`).join(', ')})` : '';
            if (swatch.style.backgroundImage !== spectrum) swatch.style.backgroundImage = spectrum;
        }
        if (description) {
            const label = sample?.fixtureDescriptions?.[index] ?? '';
            if (description.textContent !== label) description.textContent = label;
            description.parentElement.hidden = !label;
        }
        const percent = Number.isFinite(level) ? Math.round(level * 100) : 0;
        const percentLabel = Number.isFinite(level) ? `${percent}%` : '—';
        row.classList.toggle('is-lit', followsLiveShow() ? levels[index] > 0 : percent > 0);
        if (value.textContent === percentLabel) return;
        value.textContent = percentLabel;
        fill.style.transform = `scaleX(${percent / 100})`;
    });
}

function render(sample) {
    if (sample?.colors) {
        if (sample.floorTargets || sample.dmxPositions ||
            sample.colors.some((color, index) => color !== colors[index] || sample.levels[index] !== levels[index])) {
            colors = sample.colors;
            levels = sample.levels;
            stage.render(levels, sample);
        }
    } else if (sample?.level !== undefined) {
        if (sample.panAngles || sample.floorTargets || sample.dmxPositions ||
            levels.some(level => level !== sample.level)) {
            levels.fill(sample.level);
            stage.render(levels, sample);
        }
    } else {
        colors = [];
        levels.fill(0);
        if (sample) {
            levels[sample.from] = 1 - sample.incoming;
            levels[sample.to] += sample.incoming;
        }
        stage.render(levels);
    }
    describeUi(sample);
}

function sampleMusicShow(beat, sync) {
    const cue = sync.cue;
    let sample = sampleShow32(beat, showRig, cue);
    if (cue && sync.showFrame?.cue && cue.revision !== sync.showFrame.cue.revision) {
        sync.showTransition = { frame: sync.showFrame.sample, start: beat };
    } else if (!cue) {
        sync.showTransition = undefined;
    }
    if (sync.showTransition) {
        const mix = Math.max(0, (beat - sync.showTransition.start) / .25);
        if (mix >= 1) sync.showTransition = undefined;
        else sample = blendShowFrames(sync.showTransition.frame, sample, mix);
    }
    sync.showFrame = { cue, sample };
    return sample;
}

function renderAt(beat, sync) {
    let sample;
    switch (patternSelect.value) {
        case 'accent': sample = sampleDownbeatAccent(beat); break;
        case 'mirror': sample = sampleMirrorSweep(beat, fixtures.length); break;
        case 'fan': sample = sampleFanOpening(beat, fixtures.length); break;
        case 'palette': sample = samplePaletteChange(beat, fixtureColorModes); break;
        case 'show32': sample = sync ? sampleMusicShow(beat, sync) : sampleShow32(beat, showRig); break;
        case 'saved': sample = sampleStoredMovement(beat, savedEffect, savedTracks); break;
        default: sample = sampleChase(beat, fixtures.length);
    }
    render(sample);
    return sample.complete;
}

function drawFrame(time) {
    if (musicSync) {
        drawMusicFrame(musicSync, time);
        frameId = requestAnimationFrame(drawFrame);
        return;
    }
    const complete = renderAt(beatAt(time));
    frameId = complete ? undefined : requestAnimationFrame(drawFrame);
}

function setStatus(message, error = false) {
    if (status.textContent !== message) status.textContent = message;
    status.classList.toggle('error', error);
}

function updateBpmControls() {
    const external = usesOs2l();
    bpmInput.disabled = external;
    slowerButton.disabled = external || bpm <= minBpm;
    fasterButton.disabled = external || bpm >= maxBpm;
    const measured = musicSync?.anchor?.bpm;
    const displayed = external ? (measured === undefined ? '' : String(Math.round(measured * 10) / 10)) : String(bpm);
    if (bpmInput.value !== displayed) bpmInput.value = displayed;
}

async function pollOs2l(sync) {
    const request = new AbortController();
    sync.request = request;
    const timeout = setTimeout(() => request.abort(), 1200);
    let delay = 85;
    try {
        const sentAt = performance.now();
        const response = await fetch('/api/virtualdj/clock', { cache: 'no-store', signal: request.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const snapshot = await response.json();
        if (typeof snapshot?.active !== 'boolean' || (snapshot.active &&
            ![snapshot.beat, snapshot.bpm, snapshot.expiresInMs].every(Number.isFinite))) {
            throw new Error('Respuesta de reloj OS2L inválida.');
        }
        const receivedAt = performance.now();
        if (musicSync !== sync) return;

        const sampledAt = (sentAt + receivedAt) / 2;
        if (snapshot.active) {
            sync.anchor = { beat: snapshot.beat, bpm: snapshot.bpm, time: sampledAt,
                until: sampledAt + snapshot.expiresInMs };
            sync.cue = snapshot.cue;
        } else if (sync.anchor) {
            sync.anchor = { beat: snapshot.beat ?? sync.lastBeat ?? sync.anchor.beat, bpm: sync.anchor.bpm,
                time: receivedAt, until: receivedAt };
        }
        sync.unavailable = false;
        updateBpmControls();
    } catch {
        delay = 750;
        if (musicSync === sync) sync.unavailable = true;
    } finally {
        clearTimeout(timeout);
        if (musicSync === sync) sync.timer = setTimeout(() => pollOs2l(sync), delay);
    }
}

function drawMusicFrame(sync, time) {
    if (time - sync.lastDraw < 1000 / 30 - 1) return;
    sync.lastDraw = time;
    const anchor = sync.anchor;
    const playing = anchor && time < anchor.until;
    const cue = isShow32() ? sync.cue : undefined;
    if (playing && cue) setStatus(cue.mode === 'break' ? 'Break · VirtualDJ' : 'Drop · VirtualDJ');
    else if (playing) setStatus(liveId ? 'Art-Net sincronizado con VirtualDJ' : 'Sincronizado con VirtualDJ');
    else if (anchor) setStatus('Señal OS2L perdida · en pausa');
    else if (sync.unavailable) setStatus('Reloj OS2L no disponible', true);
    else setStatus('Esperando beat de VirtualDJ…');
    if (!anchor) return;

    const elapsed = Math.max(0, Math.min(time, anchor.until) - anchor.time);
    const beat = Math.min(Math.floor(anchor.beat) + .999999, anchor.beat + elapsed * anchor.bpm / 60000);
    if (isFanOpening() && (sync.fanStart === undefined || Math.floor(beat) < Math.floor(sync.lastBeat))) {
        sync.fanStart = beat;
    }
    sync.lastBeat = beat;
    const effectBeat = isFanOpening() ? Math.min(4, Math.max(0, beat - sync.fanStart)) : beat;
    if (effectBeat !== sync.lastRendered || cue?.revision !== sync.renderedCue) {
        sync.lastRendered = effectBeat;
        sync.renderedCue = cue?.revision;
        renderAt(effectBeat, sync);
    }
}

function stopOs2l() {
    if (!musicSync) return;
    clearTimeout(musicSync.timer);
    musicSync.request.abort();
    musicSync = undefined;
}

async function getLiveShowData(path, signal) {
    const response = await fetch(`/api/visualizer/live${path}`, { signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

function renderFollowFrame(sync) {
    if (sync.universes) render(sampleLiveShow(fixtures, sync.profiles, sync.universes, sync.laserScene));
    else render(null);
}

async function readActiveLaserScene(signal) {
    const response = await fetch('/api/shows?group=laser', { signal, cache: 'no-store' });
    if (!response.ok) return undefined;
    const { shows } = await response.json();
    return activeLaserScene(shows);
}

async function pollLiveShow(sync) {
    const request = new AbortController();
    sync.request = request;
    const startedAt = performance.now();
    const timeout = setTimeout(() => request.abort(), sync.profiles ? 1500 : 5000);
    let delay = 1000 / 30;
    try {
        if (!sync.profiles) sync.profiles = buildLiveProfiles(await getLiveShowData('/patch', request.signal));
        if (followSync !== sync) return;
        const frame = await getLiveShowData('', request.signal);
        if (followSync !== sync) return;

        const changed = frame.universes.length !== sync.raw?.length ||
            frame.universes.some((universe, index) => universe !== sync.raw[index]);
        if (changed) {
            sync.universes = decodeLiveFrame(frame.universes);
            sync.raw = frame.universes;
        }
        const previousLaserScene = sync.laserScene;
        if (!needsLaserScene(fixtures, sync.universes)) {
            sync.laserScene = undefined;
            sync.nextLaserLookup = 0;
        } else if (startedAt >= (sync.nextLaserLookup ?? 0)) {
            sync.nextLaserLookup = startedAt + 400;
            sync.laserScene = await readActiveLaserScene(request.signal).catch(() => undefined);
            if (followSync !== sync) return;
        }
        if (changed || sync.laserScene !== previousLaserScene) renderFollowFrame(sync);
        setStatus(frame.artNetConnected ? 'Siguiendo show · Art-Net conectado' : 'Siguiendo show local · Sin nodo Art-Net');
        delay = Math.max(0, delay - (performance.now() - startedAt));
    } catch {
        if (followSync !== sync) return;
        setStatus(sync.universes ? 'Conexión perdida · Último estado DMX' : 'No se pudo leer el show en vivo.', true);
        delay = 750;
    } finally {
        clearTimeout(timeout);
        if (followSync === sync) sync.timer = setTimeout(() => pollLiveShow(sync), delay);
    }
}

function stopFollowing() {
    if (!followSync) return;
    clearTimeout(followSync.timer);
    followSync.request.abort();
    followSync = undefined;
}

function supportsArtNet() {
    return patternSelect.value === 'chase';
}

function isLiveOutput() {
    return supportsArtNet() && outputSelect.value === 'artnet';
}

function updateControls() {
    const locked = pending || Boolean(liveId);
    patternSelect.disabled = locked;
    savedEffectSelect.disabled = locked || !savedCatalog?.length;
    clockSelect.disabled = locked;
    groupSelect.disabled = !fixtures.length || locked || isShow32() || usesSavedEffect();
    outputSelect.disabled = locked || !supportsArtNet();
    autoButton.disabled = pending || !fixtures.length || (isLiveOutput() && fixtures.length < 2);
    autoButton.textContent = followsLiveShow() ? (running ? 'Dejar de seguir' : 'Seguir') : 'Auto';
    updateBpmControls();
}

function setRunning(next, state = null) {
    if (next === running) return;
    running = next;
    autoButton.setAttribute('aria-pressed', String(running));

    if (running && followsLiveShow()) {
        followSync = {};
        setStatus('Leyendo el show en vivo…');
        pollLiveShow(followSync);
    } else if (running) {
        if (usesOs2l()) {
            musicSync = { lastDraw: -Infinity };
            pollOs2l(musicSync);
        } else if (state) syncPlayback(state);
        else {
            anchorTime = performance.now();
            anchorBeat = 0;
            playbackBpm = bpm;
        }
        if (!musicSync) setStatus(state ? 'Salida Art-Net activa' : 'En marcha');
        drawFrame(performance.now());
    } else {
        stopOs2l();
        stopFollowing();
        cancelAnimationFrame(frameId);
        render(null);
        setStatus('Detenido');
    }
    updateControls();
}

async function postChase(action, payload, keepalive = false) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
        const sentAt = performance.now();
        const response = await fetch(`/api/chase/${action}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload), signal: controller.signal, keepalive
        });
        const data = await response.json().catch(() => null);
        if (action === 'start' && response.status === 503 && data?.error) return null;
        if (!response.ok || !data) {
            throw new Error(data?.error || 'Abre el visualizador desde el servidor Java actualizado.');
        }
        return { ...data, sentAt };
    } finally {
        clearTimeout(timer);
    }
}

function syncPlayback(state) {
    anchorTime = performance.now();
    playbackBpm = state.bpm;
    const travel = (anchorTime - state.sentAt) / 2;
    anchorBeat = state.beat + travel * playbackBpm / 60000;
}

async function renewLiveChase() {
    const id = liveId;
    if (!id || renewingId === id) return;

    renewingId = id;
    const requestedBpm = bpm;
    try {
        const state = await postChase('heartbeat', { id, bpm: requestedBpm });
        if (liveId === id && !musicSync) syncPlayback(state);
    } catch (error) {
        if (liveId === id) {
            clearLiveState();
            setStatus(error.name === 'AbortError' ? 'Se perdió la comunicación con el servidor.' : error.message, true);
            postChase('stop', { id }, true).catch(() => {});
        }
    } finally {
        if (renewingId === id) renewingId = null;
    }
    if (liveId === id && bpm !== requestedBpm) renewLiveChase();
}

function clearLiveState() {
    clearInterval(heartbeatTimer);
    liveId = null;
    setRunning(false);
}

async function toggleLiveChase() {
    pending = true;
    updateControls();
    try {
        if (liveId) {
            const id = liveId;
            clearLiveState();
            setStatus('Deteniendo salida Art-Net…');
            await postChase('stop', { id }, true);
            setStatus('Detenido');
        } else {
            setStatus('Iniciando salida Art-Net…');
            const generation = pageGeneration;
            const payload = { bpm, fixtureIds: fixtures.map(fixture => fixture.id) };
            if (usesOs2l()) payload.os2l = true;
            const state = await postChase('start', payload);
            if (generation !== pageGeneration) {
                if (state) postChase('stop', { id: state.id }, true).catch(() => {});
                return;
            }
            if (state === null) {
                outputSelect.value = 'preview';
                showOutput();
                setRunning(true);
                setStatus('Sin nodo Art-Net · Simulación en marcha');
                return;
            }
            liveId = state.id;
            setRunning(true, state);
            heartbeatTimer = setInterval(renewLiveChase, 1000);
            if (!usesOs2l() && state.bpm !== bpm) renewLiveChase();
        }
    } catch (error) {
        setStatus(error.name === 'AbortError' ? 'El servidor no respondió a tiempo.' : error.message, true);
    } finally {
        pending = false;
        updateControls();
    }
}

autoButton.addEventListener('click', () => {
    if (isLiveOutput()) toggleLiveChase();
    else setRunning(!running);
});

function showOutput() {
    outputLabel.textContent = followsLiveShow() ? 'Monitor DMX · Solo lectura' :
        isLiveOutput() ? 'Salida Art-Net' : 'Simulación local';
    liveHint.hidden = !isLiveOutput();
}

outputSelect.addEventListener('change', () => {
    setRunning(false);
    showOutput();
    showReadyStatus();
    updateControls();
});

clockSelect.addEventListener('change', () => {
    setRunning(false);
    showReadyStatus();
    updateControls();
});

function updatePattern() {
    if (followsLiveShow()) {
        title.textContent = 'Seguir show en vivo';
        patternHint.textContent = 'Inicia una secuencia en Swing para ver sus luces y movimientos aquí, con o sin nodo Art-Net.';
    } else if (isDownbeatAccent()) {
        title.textContent = 'Acento de compás';
        patternHint.textContent = 'Los fixtures suben juntos en el primer beat y vuelven al nivel base en medio beat.';
    } else if (isMirrorSweep()) {
        title.textContent = 'Barrido en espejo';
        patternHint.textContent = 'Los cabezales giran en sentidos opuestos. Abren en cuatro beats y cierran en los cuatro siguientes.';
    } else if (isFanOpening()) {
        title.textContent = 'Apertura en abanico';
        patternHint.textContent = 'Los haces parten cerca del centro, se separan en cuatro beats y mantienen la apertura final.';
    } else if (isPaletteChange()) {
        title.textContent = 'Cambio de paleta';
        patternHint.textContent = 'Cada 16 beats cambia la paleta. Los RGB funden en un beat y las ruedas cambian con el dimmer a cero.';
    } else if (isShow32()) {
        title.textContent = 'Show de 32 beats';
        patternHint.textContent = 'Los washes combinan acentos, chase y color. Los cabezales pasan del espejo al abanico y vuelven al centro.';
    } else if (usesSavedEffect()) {
        title.textContent = savedEffect?.effect.name ?? 'Efectos guardados';
        patternHint.textContent = savedEffect ?
            `${savedKinds.get(savedEffect.effect.kind)} · ${savedEffect.effect.models.join(', ')} · ${savedEffect.tracks.length} fixtures` :
            'Elige una trayectoria de tu biblioteca de efectos.';
    } else {
        title.textContent = 'Chase de ida y vuelta';
        patternHint.textContent = 'Un fixture por beat, con fundido entre posiciones.';
    }

    if (!supportsArtNet()) outputSelect.value = 'preview';
    artNetOption.disabled = !supportsArtNet();
    showTimeline.hidden = !isShow32();
    savedEffectField.hidden = !usesSavedEffect();
    groupSelect.closest('.field').hidden = usesSavedEffect();
    outputSelect.closest('.field').hidden = usesSavedEffect() || followsLiveShow();
    clockSelect.closest('.field').hidden = followsLiveShow();
    bpmInput.closest('.field').hidden = followsLiveShow();
    progress.parentElement.hidden = followsLiveShow();
    showOutput();
    if (fixtureGroups.length) {
        const preferred = followsLiveShow() ? '0' : groupSelect.value;
        if (isPaletteChange() && !colorModes) {
            if (preferred !== '') preferredPaletteGroup = preferred;
            loadPaletteModes();
        }
        updateFixtureOptions(preferred, isFanOpening() || isPaletteChange() || isShow32());
    } else {
        render(null);
        updateControls();
    }
}

patternSelect.addEventListener('change', () => {
    if (followSync || followsLiveShow()) setRunning(false);
    if (usesSavedEffect()) loadSavedEffect();
    else {
        savedRequest?.abort();
        updatePattern();
    }
});

savedEffectSelect.addEventListener('change', loadSavedEffect);

function fillSavedEffects(entries) {
    const groups = [];
    for (const [kind, label] of savedKinds) {
        const options = entries.filter(effect => effect.kind === kind)
            .map(effect => new Option(`${effect.name} · ${effect.models.join(', ')}`, effect.id));
        if (!options.length) continue;
        const group = document.createElement('optgroup');
        group.label = label;
        group.append(...options);
        groups.push(group);
    }
    savedEffectSelect.replaceChildren(...(groups.length ? groups : [new Option('Sin efectos disponibles', '')]));
}

async function getSavedEffectData(path, signal) {
    const response = await fetch(`/api/visualizer/effects${path}`, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

async function loadSavedEffect() {
    savedRequest?.abort();
    const request = new AbortController();
    savedRequest = request;
    if (running) setRunning(false);
    savedEffect = undefined;
    savedStatus = 'loading';
    updatePattern();
    try {
        if (!savedCatalog) {
            const { effects } = await getSavedEffectData('', request.signal);
            if (request.signal.aborted) return;
            savedCatalog = effects;
            fillSavedEffects(effects);
        }
        if (savedEffectSelect.value) {
            const data = await getSavedEffectData(`/${savedEffectSelect.value}`, request.signal);
            if (request.signal.aborted) return;
            savedEffect = { ...data, byFixture: new Map(data.tracks.map(track => [track.fixtureId, track.positions])) };
        }
        savedStatus = 'ready';
    } catch (error) {
        if (request.signal.aborted) return;
        if (!savedCatalog) savedEffectSelect.replaceChildren(new Option('Biblioteca no disponible', ''));
        savedStatus = 'error';
        console.error('Error cargando efectos del visualizador:', error);
    } finally {
        if (savedRequest === request) savedRequest = undefined;
    }
    if (usesSavedEffect()) updatePattern();
}

window.addEventListener('pagehide', () => {
    pageGeneration++;
    if (liveId) {
        const id = liveId;
        clearLiveState();
        postChase('stop', { id }, true).catch(() => {});
    } else if (musicSync || followSync) {
        setRunning(false);
    }
});

function renderMeters() {
    const fragment = document.createDocumentFragment();
    meters = fixtures.map((fixture, index) => {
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
        const pan = document.createElement('span');
        pan.className = 'fixture-pan';
        pan.hidden = true;
        const mount = document.createElement('span');
        mount.className = 'fixture-truss';
        mount.hidden = true;
        row.append(metadata, bar, pan, mount);
        let swatch;
        let description;
        if (isPaletteChange() || isShow32()) {
            const colorHint = document.createElement('span');
            colorHint.className = 'fixture-color';
            swatch = document.createElement('span');
            swatch.className = 'fixture-swatch';
            swatch.setAttribute('aria-hidden', 'true');
            let role;
            if (isShow32()) {
                const assignment = showRig.fixtures[index];
                role = assignment.role === 'wash' ? `Wash · grupo ${assignment.group + 1}` : 'Cabezal';
            } else {
                role = colorModes.get(fixture.id) === 'wheel' ? 'Rueda de color' : 'RGB';
            }
            colorHint.append(swatch, role);
            row.append(colorHint);
        } else if (followsLiveShow()) {
            const colorHint = document.createElement('span');
            colorHint.className = 'fixture-color';
            colorHint.hidden = true;
            description = document.createElement('span');
            if (!isSpider(fixture)) {
                swatch = document.createElement('span');
                swatch.className = 'fixture-swatch';
                swatch.setAttribute('aria-hidden', 'true');
                colorHint.append(swatch);
            }
            colorHint.append(description);
            row.append(colorHint);
        }
        fragment.append(row);
        return { row, value, fill, pan, mount, swatch, description };
    });
    fixtureList.replaceChildren(fragment);
}

function showReadyStatus() {
    if (!fixtures.length) {
        if (usesSavedEffect()) {
            if (savedStatus === 'loading') setStatus('Cargando efecto guardado…');
            else if (savedStatus === 'error') setStatus('No se pudieron cargar los efectos guardados.', true);
            else setStatus('No hay trayectorias para los fixtures activos.');
        } else if (isPaletteChange()) {
            if (paletteLoading) setStatus('Leyendo el patch DMX…');
            else if (!colorModes) setStatus('No se pudo leer el patch DMX.', true);
            else setStatus('No hay fixtures activos con RGB o rueda y dimmer.');
        } else if (isShow32()) setStatus('No hay washes ni cabezales activos para el show.');
        else if (usesMovingHeads() && fixtureGroups.length) setStatus('Se necesitan al menos dos cabezales activos.');
        return;
    }
    setStatus(isLiveOutput() && fixtures.length < 2 ? 'Selecciona al menos dos fixtures.' : 'Preparado');
}

function fixturesForPattern(group) {
    if (!group) return [];
    if (usesSavedEffect()) return group.fixtures.filter(fixture => savedEffect?.byFixture.has(fixture.id));
    if (isShow32()) return group.fixtures.filter(show32FixtureRole);
    if (isPaletteChange()) return group.fixtures.filter(fixture => colorModes?.has(fixture.id));
    return usesMovingHeads() ? group.fixtures.filter(fixture => fixture.type === 'robotic') : group.fixtures;
}

function updateFixtureOptions(preferred, restartBeat = false) {
    const minCount = usesMovingHeads() ? 2 : 1;
    const groups = isShow32() || usesSavedEffect() ? fixtureGroups.slice(0, 1) : fixtureGroups;
    const allName = usesSavedEffect() ? 'Fixtures del efecto' : isShow32() ? 'Montaje del show' :
        isPaletteChange() ? 'Todos con color' : usesMovingHeads() ? 'Todos los cabezales' : null;
    const choices = groups.map((group, index) => ({
        value: String(index),
        name: index === 0 && allName ? allName : group.name,
        count: fixturesForPattern(group).length
    })).filter(group => group.count >= minCount);
    const selected = choices.find(group => group.value === preferred) ??
        choices.find(group => group.value !== '0' && group.count > 1) ?? choices[0];
    if (selected) {
        groupSelect.replaceChildren(...choices.map(group => new Option(`${group.name} · ${group.count}`, group.value)));
        groupSelect.value = selected.value;
    } else {
        groupSelect.replaceChildren(new Option('Sin grupos disponibles', ''));
    }
    selectGroup(restartBeat);
}

function updateStageMount(preserveFrame = false) {
    const placements = fixtures.map(fixture => ({
        ...trussLayout.positions.get(fixture.id),
        id: fixture.id,
        spider: isSpider(fixture),
        derby: isDerby(fixture),
        laser: isLaser(fixture)
    }));
    placements.forEach(({ side, position }, index) => {
        const mount = meters[index].mount;
        mount.hidden = !trussLayout.dual;
        if (!mount.hidden) mount.textContent = `Truss ${side.toUpperCase()} · ${position}`;
    });
    stage.setFixtures(placements, {
        zoom: trussLayout.dual ? 1 : (usesMovingHeads() || isShow32() || usesSavedEffect() || followsLiveShow() ? .86 : 1),
        roles: isShow32() || followsLiveShow() ? fixtures.map(show32FixtureRole) : [],
        dual: trussLayout.dual, preserveFrame
    });
}

function selectGroup(restartBeat) {
    const group = groupSelect.value === '' ? null : fixtureGroups[Number(groupSelect.value)];
    fixtures = fixturesForPattern(group);
    savedTracks = usesSavedEffect() ? fixtures.map(fixture => savedEffect.byFixture.get(fixture.id)) : [];
    levels = new Array(fixtures.length).fill(0);
    colors = [];
    fixtureColorModes = isPaletteChange() ? fixtures.map(fixture => colorModes.get(fixture.id)) : [];
    const showRoles = isShow32() || followsLiveShow() ? fixtures.map(show32FixtureRole) : [];
    showRig = isShow32() ? createShow32Rig(showRoles) : undefined;
    renderMeters();
    updateStageMount();
    if (followSync) {
        renderFollowFrame(followSync);
    } else if (running && fixtures.length) {
        const now = performance.now();
        if (restartBeat) {
            anchorTime = now;
            anchorBeat = 0;
        }
        if (musicSync) {
            musicSync.lastDraw = -Infinity;
            musicSync.lastRendered = undefined;
            musicSync.fanStart = undefined;
            musicSync.showFrame = undefined;
            musicSync.showTransition = undefined;
        }
        cancelAnimationFrame(frameId);
        drawFrame(now);
    } else {
        if (running) setRunning(false);
        else render(null);
        showReadyStatus();
    }
    updateControls();
}

groupSelect.addEventListener('change', () => selectGroup(true));

function detectColorModes(dmxMap) {
    const channelsByFixture = new Map();
    const rgbNames = new Map([
        ['red', 'red'], ['rojo', 'red'], ['green', 'green'], ['verde', 'green'], ['blue', 'blue'], ['azul', 'blue']
    ]);
    for (const { fixtureId, channelName } of dmxMap) {
        if (!channelName) continue;
        if (!channelsByFixture.has(fixtureId)) channelsByFixture.set(fixtureId, new Set());
        channelsByFixture.get(fixtureId).add(channelName.trim().toLowerCase().replace(/[_-]+/g, ' '));
    }

    const modes = new Map();
    for (const [id, channels] of channelsByFixture) {
        const rgbBanks = new Map();
        for (const channel of channels) {
            const [name, ...suffix] = channel.split('.');
            const color = rgbNames.get(name);
            if (!color) continue;
            const bank = suffix.join('.');
            if (!rgbBanks.has(bank)) rgbBanks.set(bank, new Set());
            rgbBanks.get(bank).add(color);
        }
        if ([...rgbBanks.values()].some(colors => colors.size === 3)) modes.set(id, 'rgb');
        else if ((channels.has('color wheel') || channels.has('rueda de color')) &&
            (channels.has('dimmer') || channels.has('master dimmer'))) modes.set(id, 'wheel');
    }
    return modes;
}

async function loadPaletteModes() {
    if (paletteLoading) return;
    paletteLoading = true;
    try {
        const response = await fetch('/api/dmx-map');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const { dmxMap } = await response.json();
        colorModes = detectColorModes(dmxMap);
    } catch (error) {
        console.error('Error cargando el patch DMX del visualizador:', error);
    } finally {
        paletteLoading = false;
        if (isPaletteChange()) updateFixtureOptions(preferredPaletteGroup, true);
    }
}

async function loadFixtures() {
    try {
        const response = await fetch('/api/fixtures');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const configuration = await response.json();
        const configured = configuration.fixtures
            .sort((a, b) => a.universe - b.universe || a.address - b.address || a.id - b.id);
        const active = configured.filter(fixture => fixture.activo !== false);
        trussLayout.setFixtures(configured);
        if (!active.length) {
            groupSelect.replaceChildren(new Option('Sin fixtures activos', ''));
            setStatus('No hay fixtures activos en la configuración.');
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
        if (isPaletteChange()) updatePattern();
        else updateFixtureOptions(followsLiveShow() ? '0' : undefined);
        if (openLiveMonitor && followsLiveShow() && fixtures.length) setRunning(true);
    } catch (error) {
        groupSelect.replaceChildren(new Option('Fixtures no disponibles', ''));
        setStatus('No se pudieron cargar los fixtures.', true);
        console.error('Error cargando fixtures del visualizador:', error);
    }
}

if (openLiveMonitor) patternSelect.value = 'follow';
updatePattern();
updateStageMount();
loadFixtures();
