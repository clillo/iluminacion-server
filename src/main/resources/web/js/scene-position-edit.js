const urlParams = new URLSearchParams(window.location.search);
const sceneId = urlParams.get('id');
let sceneData = null;
let fixtures = [];
let selectedFixture = null;
let canvasDrag = null;

const MAX_DMX = 65535;
const CENTER_DMX = Math.floor(MAX_DMX / 2);
const canvas = document.getElementById('positionCanvas');
const ctx = canvas.getContext('2d');
const fineButton = document.getElementById('encoderFine');
const centerFixtureButton = document.getElementById('centerFixture');
const savePositionsButton = document.getElementById('savePositionsButton');
const previewStatus = document.getElementById('positionPreviewStatus');
const encoders = [
    { coordinate: 'x', element: document.getElementById('panEncoder'), readout: document.getElementById('panEncoderValue') },
    { coordinate: 'y', element: document.getElementById('tiltEncoder'), readout: document.getElementById('tiltEncoderValue') }
];
let currentIncrement = 1;
let invertPan = false;
let invertTilt = false;
let fineAdjustment = false;

function resizeCanvas() {
    canvas.width = canvas.height = Math.max(1, canvas.clientWidth);
    drawCanvas();
}

function setIncrement(value) {
    currentIncrement = value;
    // Actualizar botones activos
    document.querySelectorAll('.increment-btn').forEach(btn => {
        if (parseInt(btn.dataset.increment) === value) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });
}

function toggleInvert(type) {
    if (type === 'pan') {
        invertPan = !invertPan;
        const btn = document.getElementById('toggleInvertPan');
        if (invertPan) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    } else if (type === 'tilt') {
        invertTilt = !invertTilt;
        const btn = document.getElementById('toggleInvertTilt');
        if (invertTilt) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    }
}

const pendingPositions = new Map();
let previewTimer = null;
let activePreview = null;
let savingPositions = false;

function sendToArtNetRealTime(fixture) {
    const { fixtureId, pan, panFine, tilt, tiltFine } = fixture;
    pendingPositions.set(fixtureId, { fixtureId, pan, panFine, tilt, tiltFine });
    schedulePositionPreview();
}

function schedulePositionPreview() {
    if (!sceneId || !pendingPositions.size || savingPositions || previewTimer !== null || activePreview) return;
    // Limit network traffic while retaining the most recent position of each fixture.
    previewTimer = setTimeout(async () => {
        previewTimer = null;
        const positions = [...pendingPositions.values()];
        pendingPositions.clear();
        activePreview = sendPositionPreviews(positions);
        await activePreview;
        activePreview = null;
        schedulePositionPreview();
    }, 50);
}

async function sendPositionPreviews(positions) {
    let failed = false;
    for (const position of positions) {
        try {
            const response = await fetch(`/api/scenes/${sceneId}/send-point`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(position)
            });
            if (!response.ok) throw new Error(await response.text());
        } catch (error) {
            failed = true;
            console.error('Error enviando a ArtNet:', error);
        }
    }
    previewStatus.hidden = !failed;
    previewStatus.textContent = failed ? 'No se pudo enviar una posición a Art-Net.' : '';
}

function hasCoordinate(value) {
    return Number.isInteger(value) && value >= 0 && value <= MAX_DMX;
}

function clampDmx(value) {
    return Math.max(0, Math.min(MAX_DMX, value));
}

function setFixturePosition(fixture, x, y) {
    if (x === fixture.x && y === fixture.y) return false;
    if (hasCoordinate(x)) {
        const data = dmxToPanTilt(x);
        fixture.x = x;
        fixture.pan = data.coarse;
        fixture.panFine = data.fine;
    }
    if (hasCoordinate(y)) {
        const data = dmxToPanTilt(y);
        fixture.y = y;
        fixture.tilt = data.coarse;
        fixture.tiltFine = data.fine;
    }
    return true;
}

function updateSelectedPosition(x, y) {
    if (!selectedFixture || !setFixturePosition(selectedFixture, x, y)) return;
    refreshPositions();
    sendToArtNetRealTime(selectedFixture);
}

function refreshPositions() {
    drawCanvas();
    renderTable(fixtures);
    updateFixtureInfo(selectedFixture);
    updatePositionControls();
}

function moveFixture(direction) {
    if (!selectedFixture || !hasCoordinate(selectedFixture.x) || !hasCoordinate(selectedFixture.y)) return;

    const { x, y } = selectedFixture;
    const panStep = invertPan ? -currentIncrement : currentIncrement;
    const tiltStep = invertTilt ? -currentIncrement : currentIncrement;
    switch (direction) {
        case 'up': updateSelectedPosition(x, clampDmx(y - tiltStep)); break;
        case 'down': updateSelectedPosition(x, clampDmx(y + tiltStep)); break;
        case 'left': updateSelectedPosition(clampDmx(x - panStep), y); break;
        case 'right': updateSelectedPosition(clampDmx(x + panStep), y); break;
    }
}

function updatePositionControls() {
    const hasPan = hasCoordinate(selectedFixture?.x);
    const hasTilt = hasCoordinate(selectedFixture?.y);
    for (const id of ['btnUp', 'btnDown', 'btnLeft', 'btnRight']) {
        document.getElementById(id).disabled = !hasPan || !hasTilt;
    }
    fineButton.disabled = centerFixtureButton.disabled = !hasPan && !hasTilt;

    for (const { coordinate, element, readout } of encoders) {
        const value = selectedFixture?.[coordinate];
        const enabled = hasCoordinate(value);
        element.tabIndex = enabled ? 0 : -1;
        element.setAttribute('aria-disabled', String(!enabled));
        element.style.setProperty('--encoder-rotation', enabled ? `${(value / MAX_DMX - .5) * 330}deg` : '0deg');
        readout.textContent = enabled ? value : '—';
        if (enabled) {
            element.setAttribute('aria-valuenow', value);
        } else {
            element.removeAttribute('aria-valuenow');
        }
    }
}

function selectFixture(fixture) {
    if (selectedFixture !== fixture) {
        endCanvasDrag();
        for (const encoder of encoders) encoder.endGesture();
    }
    selectedFixture = fixture;
    updateFixtureInfo(fixture);
    updatePositionControls();
    updateRadioSelection();
    drawCanvas();
}

function selectFixtureFromRadio(fixtureId) {
    const fixture = fixtures.find(f => f.fixtureId === fixtureId);
    if (fixture) selectFixture(fixture);
}

function updateRadioSelection() {
    document.querySelectorAll('.radio-item').forEach(item => {
        const fixtureId = parseInt(item.dataset.fixtureId);
        if (selectedFixture && selectedFixture.fixtureId === fixtureId) {
            item.classList.add('selected');
            item.querySelector('input[type="radio"]').checked = true;
        } else {
            item.classList.remove('selected');
            item.querySelector('input[type="radio"]').checked = false;
        }
    });
}

function renderFixtureRadioList() {
    const container = document.getElementById('fixtureRadioList');
    if (!fixtures || fixtures.length === 0) {
        container.innerHTML = '<div class="empty">No hay fixtures disponibles</div>';
        return;
    }

    container.innerHTML = fixtures.map(fixture => {
        const fixtureName = fixture.fixtureName || `Fixture ${fixture.fixtureId}`;
        return `
            <div class="radio-item" data-fixture-id="${fixture.fixtureId}" onclick="selectFixtureFromRadio(${fixture.fixtureId})">
                <input type="radio" name="fixtureSelect" id="fixture_${fixture.fixtureId}" value="${fixture.fixtureId}" onchange="selectFixtureFromRadio(${fixture.fixtureId})">
                <label for="fixture_${fixture.fixtureId}">
                    <strong>ID ${fixture.fixtureId}:</strong> ${fixtureName}
                </label>
            </div>
        `;
    }).join('');

    updateRadioSelection();
}

// Convertir coordenada DMX a posición en canvas
function dmxToCanvas(dmxValue) {
    return (dmxValue / MAX_DMX) * canvas.width;
}

// Convertir posición en canvas a coordenada DMX
function canvasToDmx(canvasPos) {
    return Math.round((canvasPos / canvas.width) * MAX_DMX);
}

// Convertir DMX a pan/panFine o tilt/tiltFine
function dmxToPanTilt(dmxValue) {
    const coarse = Math.floor(dmxValue / 256);
    const fine = dmxValue % 256;
    return { coarse: coarse, fine: fine };
}

function drawCanvas() {
    // Limpiar canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Dibujar cuadrícula
    ctx.strokeStyle = '#e0e0e0';
    ctx.lineWidth = 1;
    const gridSize = canvas.width / 10;
    for (let i = 0; i <= 10; i++) {
        const pos = i * gridSize;
        // Líneas verticales
        ctx.beginPath();
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, canvas.height);
        ctx.stroke();
        // Líneas horizontales
        ctx.beginPath();
        ctx.moveTo(0, pos);
        ctx.lineTo(canvas.width, pos);
        ctx.stroke();
    }

    // Dibujar ejes centrales
    ctx.strokeStyle = '#999';
    ctx.lineWidth = 2;
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    ctx.beginPath();
    ctx.moveTo(centerX, 0);
    ctx.lineTo(centerX, canvas.height);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(canvas.width, centerY);
    ctx.stroke();

    // Dibujar fixtures
    fixtures.forEach(fixture => {
        if (fixture.x === null || fixture.x === undefined || 
            fixture.y === null || fixture.y === undefined) return;

        const x = dmxToCanvas(fixture.x);
        const y = dmxToCanvas(fixture.y);

        const isSelected = selectedFixture && selectedFixture.fixtureId === fixture.fixtureId;

        // Círculo del fixture
        ctx.fillStyle = isSelected ? '#ff6b6b' : '#667eea';
        ctx.beginPath();
        ctx.arc(x, y, isSelected ? 12 : 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Etiqueta con ID del fixture
        ctx.fillStyle = 'white';
        ctx.font = 'bold 12px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(fixture.fixtureId.toString(), x, y);
    });
}

// Obtener fixture en una posición del canvas
function getFixtureAt(x, y) {
    const radius = 15;
    for (let fixture of fixtures) {
        if (fixture.x === null || fixture.x === undefined || 
            fixture.y === null || fixture.y === undefined) continue;

        const fx = dmxToCanvas(fixture.x);
        const fy = dmxToCanvas(fixture.y);

        const dx = x - fx;
        const dy = y - fy;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance <= radius) {
            return fixture;
        }
    }
    return null;
}

function canvasPoint(event) {
    const bounds = canvas.getBoundingClientRect();
    return {
        x: (event.clientX - bounds.left) * canvas.width / bounds.width,
        y: (event.clientY - bounds.top) * canvas.height / bounds.height
    };
}

function endCanvasDrag() {
    if (!canvasDrag) return;
    const { id } = canvasDrag;
    canvasDrag = null;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    canvas.style.cursor = 'crosshair';
}

canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || canvasDrag) return;
    const { x, y } = canvasPoint(event);
    const fixture = getFixtureAt(x, y);
    if (!fixture) return;

    selectFixture(fixture);
    canvas.setPointerCapture(event.pointerId);
    canvasDrag = { id: event.pointerId, x: x - dmxToCanvas(fixture.x), y: y - dmxToCanvas(fixture.y) };
    canvas.style.cursor = 'grabbing';
});

canvas.addEventListener('pointermove', event => {
    const { x, y } = canvasPoint(event);
    if (!canvasDrag) {
        canvas.style.cursor = getFixtureAt(x, y) ? 'grab' : 'crosshair';
    } else if (canvasDrag.id === event.pointerId) {
        updateSelectedPosition(clampDmx(canvasToDmx(x - canvasDrag.x)), clampDmx(canvasToDmx(y - canvasDrag.y)));
    }
});

for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(eventName, event => {
        if (canvasDrag?.id === event.pointerId) endCanvasDrag();
    });
}

function encoderAngle(element, event) {
    const bounds = element.getBoundingClientRect();
    const x = event.clientX - bounds.left - bounds.width / 2;
    const y = event.clientY - bounds.top - bounds.height / 2;
    if (Math.hypot(x, y) < bounds.width * .1) return null;
    return Math.atan2(y, x) * 180 / Math.PI;
}

function bindEncoder(encoder) {
    const { coordinate, element } = encoder;
    let gesture = null;

    function changeCoordinate(value) {
        const { x, y } = selectedFixture;
        const next = Math.round(clampDmx(value));
        if (coordinate === 'x') updateSelectedPosition(next, y);
        else updateSelectedPosition(x, next);
    }

    function direction() {
        return (coordinate === 'x' ? invertPan : invertTilt) ? -1 : 1;
    }

    encoder.endGesture = () => {
        if (!gesture) return;
        const { id } = gesture;
        gesture = null;
        if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
        element.removeAttribute('data-rotating');
    };

    element.addEventListener('pointerdown', event => {
        if (event.button !== 0 || gesture || !hasCoordinate(selectedFixture?.[coordinate])) return;
        element.setPointerCapture(event.pointerId);
        gesture = { id: event.pointerId, angle: encoderAngle(element, event), remainder: 0 };
        element.setAttribute('data-rotating', '');
    });

    element.addEventListener('pointermove', event => {
        if (gesture?.id !== event.pointerId) return;
        const angle = encoderAngle(element, event);
        const previousAngle = gesture.angle;
        gesture.angle = angle;
        if (angle === null || previousAngle === null) return;

        // Use the shortest angular difference across the -180° / 180° boundary.
        const delta = ((angle - previousAngle + 540) % 360) - 180;
        const countsPerTurn = (MAX_DMX + 1) / (fineAdjustment ? 10 : 1);
        const next = clampDmx(selectedFixture[coordinate] + gesture.remainder +
            delta * countsPerTurn * direction() / 360);
        gesture.remainder = next - Math.round(next);
        changeCoordinate(next);
    });

    for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        element.addEventListener(eventName, event => {
            if (gesture?.id === event.pointerId) encoder.endGesture();
        });
    }

    element.addEventListener('keydown', event => {
        const value = selectedFixture?.[coordinate];
        if (!hasCoordinate(value)) return;
        const step = (fineAdjustment ? Math.max(1, Math.round(currentIncrement / 10)) : currentIncrement) * direction();
        let next;
        switch (event.key) {
            case 'ArrowUp':
            case 'ArrowRight': next = value + step; break;
            case 'ArrowDown':
            case 'ArrowLeft': next = value - step; break;
            case 'Home': next = 0; break;
            case 'End': next = MAX_DMX; break;
            default: return;
        }
        event.preventDefault();
        changeCoordinate(next);
    });
}

for (const encoder of encoders) bindEncoder(encoder);

fineButton.addEventListener('click', () => {
    fineAdjustment = !fineAdjustment;
    fineButton.setAttribute('aria-pressed', String(fineAdjustment));
});

centerFixtureButton.addEventListener('click', () => {
    if (!selectedFixture) return;
    for (const encoder of encoders) encoder.endGesture();
    endCanvasDrag();
    const { x, y } = selectedFixture;
    updateSelectedPosition(hasCoordinate(x) ? CENTER_DMX : x, hasCoordinate(y) ? CENTER_DMX : y);
});

function updateFixtureInfo(fixture) {
    if (!fixture) {
        document.getElementById('selectedFixtureInfo').innerHTML =
            '<div class="info-item"><p>Selecciona un fixture de la lista o del editor gráfico para ver sus detalles.</p></div>';
        return;
    }

    const pan = fixture.pan !== null && fixture.pan !== undefined ? fixture.pan : '-';
    const panFine = fixture.panFine !== null && fixture.panFine !== undefined ? fixture.panFine : '-';
    const tilt = fixture.tilt !== null && fixture.tilt !== undefined ? fixture.tilt : '-';
    const tiltFine = fixture.tiltFine !== null && fixture.tiltFine !== undefined ? fixture.tiltFine : '-';
    const x = fixture.x !== null && fixture.x !== undefined ? fixture.x : '-';
    const y = fixture.y !== null && fixture.y !== undefined ? fixture.y : '-';

    document.getElementById('selectedFixtureInfo').innerHTML = `
        <div class="info-item">
            <strong>Fixture:</strong> ${fixture.fixtureId}${fixture.fixtureName ? ' - ' + fixture.fixtureName : ''}
        </div>
        <div class="info-item">
            <strong>Pan:</strong> ${pan} | <strong>Pan Fine:</strong> ${panFine}
        </div>
        <div class="info-item">
            <strong>Tilt:</strong> ${tilt} | <strong>Tilt Fine:</strong> ${tiltFine}
        </div>
        <div class="info-item">
            <strong>X:</strong> ${x} | <strong>Y:</strong> ${y}
        </div>
    `;
}

function resetView() {
    selectFixture(null);
}

function centerAll() {
    for (const encoder of encoders) encoder.endGesture();
    endCanvasDrag();
    for (const fixture of fixtures) {
        const { x, y } = fixture;
        setFixturePosition(fixture, hasCoordinate(x) ? CENTER_DMX : x, hasCoordinate(y) ? CENTER_DMX : y);
    }
    refreshPositions();
}

async function savePositions() {
    if (savingPositions || !fixtures.length) return;
    savingPositions = true;
    savePositionsButton.disabled = true;
    const body = JSON.stringify({ fixtures });
    // Save sends the same coordinates to Art-Net. Drain older requests first so they cannot overwrite them.
    clearTimeout(previewTimer);
    previewTimer = null;
    const queuedBeforeSave = new Map(pendingPositions);
    pendingPositions.clear();
    let saved = false;
    try {
        await activePreview;
        const response = await fetch(`/api/scenes/${sceneId}/update-positions`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body
        });
        const result = await response.json();

        if (response.ok) {
            saved = true;
            previewStatus.hidden = true;
            previewStatus.textContent = '';
            alert('Posiciones guardadas correctamente');
        } else {
            alert('Error: ' + (result.error || 'Error desconocido'));
        }
    } catch (error) {
        console.error('Error guardando posiciones:', error);
        alert('Error al guardar las posiciones');
    } finally {
        if (!saved) {
            for (const [fixtureId, position] of queuedBeforeSave) {
                if (!pendingPositions.has(fixtureId)) pendingPositions.set(fixtureId, position);
            }
        }
        savingPositions = false;
        savePositionsButton.disabled = false;
        schedulePositionPreview();
    }
}

if (!sceneId) {
    document.getElementById('tableBody').innerHTML = 
        '<tr><td colspan="7" class="empty">ID de escena no proporcionado</td></tr>';
} else {
    loadSceneData();
}

async function loadSceneData() {
    try {
        document.getElementById('tableBody').innerHTML = '<tr><td colspan="7" class="loading">Cargando posiciones...</td></tr>';

        const response = await fetch(`/api/scenes/${sceneId}`);
        sceneData = await response.json();

        // Mostrar información de la escena
        document.getElementById('sceneInfo').innerHTML = 
            `<strong>Escena ID:</strong> ${sceneData.id} | ` +
            `<strong>Nombre:</strong> ${sceneData.name || '-'} | ` +
            `<strong>Path:</strong> ${sceneData.path || '-'}`;

        // Cargar fixtures
        if (sceneData.fixtures && sceneData.fixtures.length > 0) {
            fixtures = sceneData.fixtures;
            renderTable(fixtures);
            renderFixtureRadioList();
            resizeCanvas();
            updatePositionControls();
            drawCanvas();
        } else {
            document.getElementById('tableBody').innerHTML = 
                '<tr><td colspan="7" class="empty">No se encontraron fixtures con posiciones</td></tr>';
        }
    } catch (error) {
        console.error('Error cargando datos de escena:', error);
        document.getElementById('tableBody').innerHTML = 
            '<tr><td colspan="7" class="empty">Error al cargar los datos de la escena</td></tr>';
    }
}

function renderTable(fixtures) {
    const tbody = document.getElementById('tableBody');

    tbody.innerHTML = fixtures.map(fixture => {
        const pan = fixture.pan !== null && fixture.pan !== undefined ? fixture.pan : '-';
        const panFine = fixture.panFine !== null && fixture.panFine !== undefined ? fixture.panFine : '-';
        const tilt = fixture.tilt !== null && fixture.tilt !== undefined ? fixture.tilt : '-';
        const tiltFine = fixture.tiltFine !== null && fixture.tiltFine !== undefined ? fixture.tiltFine : '-';
        const x = fixture.x !== null && fixture.x !== undefined ? fixture.x : '-';
        const y = fixture.y !== null && fixture.y !== undefined ? fixture.y : '-';

        const fixtureDisplay = fixture.fixtureName ? 
            `<span class="id-badge">${fixture.fixtureId}</span> <strong>${fixture.fixtureName}</strong>` : 
            `<span class="id-badge">${fixture.fixtureId}</span>`;

        return `
            <tr>
                <td>${fixtureDisplay}</td>
                <td><span class="channel-value">${pan}</span></td>
                <td><span class="channel-value">${panFine}</span></td>
                <td><span class="channel-value">${tilt}</span></td>
                <td><span class="channel-value">${tiltFine}</span></td>
                <td><span class="coord-value">${x}</span></td>
                <td><span class="coord-value">${y}</span></td>
            </tr>
        `;
    }).join('');
}

// Ajustar canvas al redimensionar ventana
window.addEventListener('resize', resizeCanvas);
