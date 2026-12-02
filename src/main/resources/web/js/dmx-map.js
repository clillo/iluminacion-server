let fullDmxMap = {};
let allData = [];
let fixtureRanges = [];
let overlaps = [];
let maxChannels = 512;
let maxUniverses = 2;
let viewMode = 'all'; // all | used | overlaps
let patchDrag = null;
let savingPatch = false;

const FIXTURE_COLORS = [
    '#285e82', '#23665d', '#614c80', '#84512d', '#356649',
    '#445b72', '#1f6377', '#6e4c79', '#755d30', '#3a5e68'
];

async function loadDmxMap() {
    if (patchDrag || savingPatch) {
        return;
    }
    try {
        const response = await fetch('/api/dmx-map');
        const data = await response.json();
        allData = data.dmxMap || [];
        fullDmxMap = data.fullDmxMap || {};
        fixtureRanges = data.fixtureRanges || [];
        overlaps = data.overlaps || [];
        maxChannels = data.maxChannels || 512;

        const universes = [...new Set([
            ...allData.map(item => item.universe),
            ...fixtureRanges.map(r => r.universe)
        ])].sort((a, b) => a - b);
        const mapUniverses = Object.keys(fullDmxMap[1] || fullDmxMap['1'] || {})
            .map(Number)
            .filter(n => !Number.isNaN(n));
        maxUniverses = Math.max(1, ...universes, ...mapUniverses, 1);

        updateStats(data);
        renderOverlapBanner(data);
        renderPatchStrips();
        populateFixtureTypeFilter();
        renderFixtureList();
        renderOverlapList();
        renderTable();
    } catch (error) {
        console.error('Error cargando mapa DMX:', error);
        document.getElementById('tableBody').innerHTML =
            '<tr><td colspan="10" class="empty">Error al cargar los datos</td></tr>';
        document.getElementById('patchStrips').innerHTML =
            '<div class="empty-inline">Error al cargar el patch</div>';
        document.getElementById('fixtureListBody').innerHTML =
            '<tr><td colspan="8" class="empty">Error al cargar el listado</td></tr>';
    }
}

function updateStats(data) {
    const uniqueFixtures = new Set(allData.map(item => item.fixtureId));
    const uniqueUniverses = new Set(allData.map(item => item.universe));
    const usedChannelKeys = new Set(allData.map(item => `${item.universe}:${item.channel}`));

    document.getElementById('totalChannels').textContent = usedChannelKeys.size;
    document.getElementById('totalFixtures').textContent = uniqueFixtures.size;
    document.getElementById('totalUniverses').textContent = uniqueUniverses.size;
    const overlapCount = data.overlapChannelCount ?? overlaps.length;
    document.getElementById('totalOverlaps').textContent = overlapCount;
    document.querySelector('.stats').classList.toggle('has-conflicts', overlapCount > 0);
    document.getElementById('totalOverlapFixtures').textContent =
        data.overlapFixtureCount != null
            ? data.overlapFixtureCount
            : fixtureRanges.filter(r => r.overlaps).length;
}

function renderOverlapBanner(data) {
    const banner = document.getElementById('overlapBanner');
    const count = data.overlapChannelCount != null ? data.overlapChannelCount : overlaps.length;
    const fixtures = data.overlapFixtureCount != null
        ? data.overlapFixtureCount
        : fixtureRanges.filter(r => r.overlaps).length;

    if (count <= 0) {
        banner.classList.add('hidden');
        banner.textContent = '';
        return;
    }

    banner.classList.remove('hidden');
    banner.innerHTML =
        `<strong>${count} canal${count === 1 ? '' : 'es'}</strong> con solapamiento` +
        ` · <strong>${fixtures} fixture${fixtures === 1 ? '' : 's'}</strong> en conflicto. ` +
        `Usa el filtro «Solo solapes» o revisa las barras rojas del patch.`;
}

function colorForFixture(fixtureId) {
    return FIXTURE_COLORS[Math.abs(fixtureId) % FIXTURE_COLORS.length];
}

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function renderPatchStrips() {
    const container = document.getElementById('patchStrips');
    if (!fixtureRanges.length) {
        container.innerHTML = '<div class="empty-inline">No hay fixtures activos</div>';
        return;
    }

    const byUniverse = new Map();
    for (const range of fixtureRanges) {
        if (!byUniverse.has(range.universe)) {
            byUniverse.set(range.universe, []);
        }
        byUniverse.get(range.universe).push(range);
    }

    const ticks = [1, 64, 128, 192, 256, 320, 384, 448, 512];
    let html = '';

    for (const universe of [...byUniverse.keys()].sort((a, b) => a - b)) {
        const ranges = byUniverse.get(universe);
        const overlapCount = ranges.filter(r => r.overlaps).length;
        const used = ranges.reduce((sum, r) => sum + r.channelCount, 0);

        html += `<div class="patch-universe">`;
        html += `<div class="patch-universe-title">`;
        html += `<span>Universo ${universe}</span>`;
        html += `<span class="patch-universe-meta">${ranges.length} fixtures · ${used} canales` +
            (overlapCount ? ` · ${overlapCount} en solape` : '') + `</span>`;
        html += `</div>`;

        html += `<div class="patch-ruler">`;
        for (const tick of ticks) {
            const left = ((tick - 1) / (maxChannels - 1)) * 100;
            html += `<span style="left:${left}%">${tick}</span>`;
        }
        html += `</div>`;

        // Asignar filas (lanes) para que los solapes no se tapen del todo
        const lanes = [];
        const laneOf = new Map();
        for (const range of ranges) {
            let lane = 0;
            while (true) {
                const occupied = lanes[lane] || [];
                const hits = occupied.some(other =>
                    !(range.endAddress < other.startAddress || other.endAddress < range.startAddress));
                if (!hits) {
                    break;
                }
                lane++;
            }
            if (!lanes[lane]) {
                lanes[lane] = [];
            }
            lanes[lane].push(range);
            laneOf.set(range.fixtureId, lane);
        }
        const laneCount = Math.max(lanes.length, 1);
        const trackHeight = Math.max(44, laneCount * 34 + 12);

        html += `<div class="patch-track" style="height:${trackHeight}px" data-universe="${universe}">`;
        for (const range of ranges) {
            const left = ((range.startAddress - 1) / maxChannels) * 100;
            const width = (range.channelCount / maxChannels) * 100;
            const lane = laneOf.get(range.fixtureId) || 0;
            const top = 6 + lane * 34;
            const cls = range.overlaps ? 'overlap' : 'ok';
            const style = `left:${left}%;width:max(${width}%,0.4%);top:${top}px;` +
                (range.overlaps ? '' : `background:${colorForFixture(range.fixtureId)};`);
            const title = `${range.fixtureName} (#${range.fixtureId}) · ${range.fixtureModel} · ` +
                `U${range.universe} ch ${range.startAddress}–${range.endAddress} (${range.channelCount})` +
                (range.overlaps ? ' · SOLAPE' : '') +
                ' · Arrastra para cambiar dirección';
            const label = range.channelCount >= 8
                ? escapeHtml(range.fixtureName)
                : `${range.startAddress}`;
            html += `<div class="patch-bar ${cls}" style="${style}" title="${escapeHtml(title)}"` +
                ` data-fixture-id="${range.fixtureId}"` +
                ` data-universe="${range.universe}"` +
                ` data-start="${range.startAddress}"` +
                ` data-channels="${range.channelCount}"` +
                ` data-name="${escapeHtml(range.fixtureName)}">${label}</div>`;
        }
        html += `</div></div>`;
    }

    container.innerHTML = html;
    bindPatchDragHandlers(container);
}

function clampAddress(start, channelCount) {
    const maxStart = Math.max(1, maxChannels - channelCount + 1);
    return Math.max(1, Math.min(maxStart, start));
}

function addressFromTrackX(track, clientX, grabOffsetChannels, channelCount) {
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) {
        return 1;
    }
    const ratio = (clientX - rect.left) / rect.width;
    const channelUnderPointer = Math.floor(ratio * maxChannels) + 1;
    return clampAddress(channelUnderPointer - grabOffsetChannels, channelCount);
}

function wouldOverlap(fixtureId, universe, start, channelCount) {
    const end = start + channelCount - 1;
    return fixtureRanges.some(other =>
        other.fixtureId !== fixtureId &&
        other.universe === universe &&
        !(end < other.startAddress || other.endAddress < start)
    );
}

function updateDragVisual(address) {
    if (!patchDrag) {
        return;
    }
    const { bar, track, channelCount, fixtureId, universe, hint } = patchDrag;
    const left = ((address - 1) / maxChannels) * 100;
    const width = (channelCount / maxChannels) * 100;
    bar.style.left = `${left}%`;
    bar.style.width = `max(${width}%, 0.4%)`;

    const end = address + channelCount - 1;
    const conflict = wouldOverlap(fixtureId, universe, address, channelCount);
    hint.textContent = `ch ${address}–${end}` + (conflict ? ' · solapa' : '');
    hint.classList.toggle('conflict', conflict);
    hint.style.left = `clamp(62px, ${left}%, calc(100% - 62px))`;
    patchDrag.currentAddress = address;
}

function bindPatchDragHandlers(container) {
    container.querySelectorAll('.patch-bar').forEach(bar => {
        bar.addEventListener('pointerdown', onPatchPointerDown);
    });
}

function onPatchPointerDown(event) {
    if (event.button !== 0 || savingPatch) {
        return;
    }
    const bar = event.currentTarget;
    const track = bar.closest('.patch-track');
    if (!track) {
        return;
    }

    const fixtureId = Number(bar.dataset.fixtureId);
    const universe = Number(bar.dataset.universe);
    const startAddress = Number(bar.dataset.start);
    const channelCount = Number(bar.dataset.channels);
    const range = fixtureRanges.find(r => r.fixtureId === fixtureId);
    if (!range) {
        return;
    }

    const rect = track.getBoundingClientRect();
    const pointerChannel = Math.floor(((event.clientX - rect.left) / rect.width) * maxChannels) + 1;
    const grabOffsetChannels = Math.max(0, Math.min(channelCount - 1, pointerChannel - startAddress));

    const hint = document.createElement('div');
    hint.className = 'patch-drag-hint';
    track.appendChild(hint);

    bar.classList.add('dragging');
    track.classList.add('dragging');
    bar.setPointerCapture(event.pointerId);

    patchDrag = {
        bar,
        track,
        hint,
        fixtureId,
        universe,
        channelCount,
        originalAddress: startAddress,
        grabOffsetChannels,
        currentAddress: startAddress,
        pointerId: event.pointerId
    };

    updateDragVisual(startAddress);
    event.preventDefault();

    bar.addEventListener('pointermove', onPatchPointerMove);
    bar.addEventListener('pointerup', onPatchPointerUp);
    bar.addEventListener('pointercancel', onPatchPointerCancel);
}

function onPatchPointerMove(event) {
    if (!patchDrag || event.pointerId !== patchDrag.pointerId) {
        return;
    }
    const address = addressFromTrackX(
        patchDrag.track,
        event.clientX,
        patchDrag.grabOffsetChannels,
        patchDrag.channelCount
    );
    updateDragVisual(address);
}

async function onPatchPointerUp(event) {
    if (!patchDrag || event.pointerId !== patchDrag.pointerId) {
        return;
    }
    const drag = patchDrag;
    finishPatchDragListeners(drag.bar);
    cleanupPatchDragVisual(drag);

    const newAddress = drag.currentAddress;
    patchDrag = null;

    if (newAddress === drag.originalAddress) {
        // Reponer posición exacta por si hubo micro-movimiento visual
        renderPatchStrips();
        return;
    }

    await saveFixtureAddress(drag.fixtureId, newAddress);
}

function onPatchPointerCancel(event) {
    if (!patchDrag || event.pointerId !== patchDrag.pointerId) {
        return;
    }
    const drag = patchDrag;
    finishPatchDragListeners(drag.bar);
    cleanupPatchDragVisual(drag);
    patchDrag = null;
    renderPatchStrips();
}

function finishPatchDragListeners(bar) {
    bar.removeEventListener('pointermove', onPatchPointerMove);
    bar.removeEventListener('pointerup', onPatchPointerUp);
    bar.removeEventListener('pointercancel', onPatchPointerCancel);
}

function cleanupPatchDragVisual(drag) {
    drag.bar.classList.remove('dragging');
    drag.track.classList.remove('dragging');
    if (drag.hint && drag.hint.parentNode) {
        drag.hint.parentNode.removeChild(drag.hint);
    }
}

async function saveFixtureAddress(fixtureId, address) {
    savingPatch = true;
    const strips = document.getElementById('patchStrips');
    strips.style.opacity = '0.6';
    strips.style.pointerEvents = 'none';

    try {
        const getResponse = await fetch('/api/fixtures/' + fixtureId);
        if (!getResponse.ok) {
            throw new Error('No se pudo leer el fixture');
        }
        const fixture = await getResponse.json();
        fixture.address = address;

        const response = await fetch('/api/fixtures/' + fixtureId + '/update', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(fixture)
        });
        const result = await response.json();
        if (result.status !== 'ok') {
            throw new Error(result.error || 'Error al guardar');
        }
    } catch (error) {
        console.error('Error guardando dirección DMX:', error);
        alert('No se pudo guardar la dirección: ' + error.message);
    } finally {
        savingPatch = false;
        strips.style.opacity = '';
        strips.style.pointerEvents = '';
        await loadDmxMap();
    }
}

function populateFixtureTypeFilter() {
    const select = document.getElementById('fixtureTypeFilter');
    if (!select) {
        return;
    }
    const previous = select.value;
    const types = [...new Set(fixtureRanges.map(r => r.fixtureModel).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

    select.replaceChildren();
    const allOption = document.createElement('option');
    allOption.value = '';
    allOption.textContent = 'Todos los tipos';
    select.appendChild(allOption);

    for (const type of types) {
        const option = document.createElement('option');
        option.value = type;
        option.textContent = type;
        select.appendChild(option);
    }

    if (previous && types.includes(previous)) {
        select.value = previous;
    }
}

function renderFixtureList() {
    const tbody = document.getElementById('fixtureListBody');
    const searchInput = document.getElementById('searchInput').value.toLowerCase().trim();
    const typeFilter = document.getElementById('fixtureTypeFilter')?.value || '';

    const rows = fixtureRanges
        .slice()
        .sort((a, b) => a.universe - b.universe || a.startAddress - b.startAddress || a.fixtureId - b.fixtureId)
        .filter(range => {
            if (typeFilter && range.fixtureModel !== typeFilter) {
                return false;
            }
            if (!searchInput) {
                return true;
            }
            return (range.fixtureName || '').toLowerCase().includes(searchInput)
                || (range.fixtureModel || '').toLowerCase().includes(searchInput)
                || String(range.fixtureId).includes(searchInput)
                || String(range.startAddress).includes(searchInput)
                || String(range.endAddress).includes(searchInput)
                || String(range.universe).includes(searchInput);
        });

    if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="empty">No hay fixtures para mostrar</td></tr>';
        return;
    }

    tbody.innerHTML = rows.map(range => {
        const rowCls = range.overlaps ? ' class="fixture-row-overlap"' : '';
        const status = range.overlaps
            ? '<span class="fixture-status overlap">Solape</span>'
            : '<span class="fixture-status ok">OK</span>';
        return `<tr${rowCls} data-fixture-id="${range.fixtureId}">
            <td>${range.universe}</td>
            <td>
                <div class="fixture-list-name">${escapeHtml(range.fixtureName)}</div>
                <div class="fixture-list-id">#${range.fixtureId}</div>
            </td>
            <td>${escapeHtml(range.fixtureModel || '')}</td>
            <td>
                <input class="fixture-addr-input" type="number" min="1" max="512"
                    aria-label="Canal de inicio de ${escapeHtml(range.fixtureName)}"
                    id="fixture-addr-${range.fixtureId}"
                    value="${range.startAddress}"
                    data-fixture-id="${range.fixtureId}"
                    data-channels="${range.channelCount}">
            </td>
            <td class="fixture-end" id="fixture-end-${range.fixtureId}">${range.endAddress}</td>
            <td>${range.channelCount}</td>
            <td>${status}</td>
            <td>
                <button type="button" class="control-btn fixture-save-btn"
                    data-fixture-id="${range.fixtureId}">Guardar</button>
            </td>
        </tr>`;
    }).join('');

    tbody.querySelectorAll('.fixture-addr-input').forEach(input => {
        input.addEventListener('input', () => {
            const id = Number(input.dataset.fixtureId);
            const channels = Number(input.dataset.channels);
            let start = parseInt(input.value, 10);
            if (Number.isNaN(start)) {
                return;
            }
            start = clampAddress(start, channels);
            document.getElementById('fixture-end-' + id).textContent = start + channels - 1;
        });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                saveFixtureAddressFromList(Number(input.dataset.fixtureId));
            }
        });
    });

    tbody.querySelectorAll('.fixture-save-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            saveFixtureAddressFromList(Number(btn.dataset.fixtureId));
        });
    });
}

async function saveFixtureAddressFromList(fixtureId) {
    const input = document.getElementById('fixture-addr-' + fixtureId);
    if (!input) {
        return;
    }
    const channels = Number(input.dataset.channels);
    let address = parseInt(input.value, 10);
    if (Number.isNaN(address)) {
        alert('Canal de inicio inválido');
        return;
    }
    address = clampAddress(address, channels);
    input.value = address;
    document.getElementById('fixture-end-' + fixtureId).textContent = address + channels - 1;
    await saveFixtureAddress(fixtureId, address);
}

function renderOverlapList() {
    const container = document.getElementById('overlapList');
    if (!overlaps.length) {
        container.innerHTML = '<div class="empty-inline">Sin solapamientos detectados</div>';
        return;
    }

    // Agrupar canales consecutivos del mismo conjunto de fixtures para lectura más clara
    const cards = [];
    for (const conflict of overlaps) {
        const names = conflict.fixtures
            .map(f => `${f.fixtureName} (#${f.fixtureId}, ${f.channelName || 'ch' + (f.channelIndex + 1)})`)
            .join(' ↔ ');
        cards.push({
            universe: conflict.universe,
            channel: conflict.channel,
            names
        });
    }

    // Compactar runs consecutivos con los mismos nombres
    const compact = [];
    for (const card of cards) {
        const prev = compact[compact.length - 1];
        if (prev && prev.universe === card.universe && prev.names === card.names
            && prev.endChannel + 1 === card.channel) {
            prev.endChannel = card.channel;
        } else {
            compact.push({
                universe: card.universe,
                startChannel: card.channel,
                endChannel: card.channel,
                names: card.names
            });
        }
    }

    container.innerHTML = compact.map(c => {
        const range = c.startChannel === c.endChannel
            ? `ch ${c.startChannel}`
            : `ch ${c.startChannel}–${c.endChannel}`;
        return `<div class="overlap-card">
            <div class="overlap-card-title">U${c.universe} · ${range}</div>
            <div class="overlap-card-fixtures">${escapeHtml(c.names)}</div>
        </div>`;
    }).join('');
}

function getOccupants(channel, universe) {
    const channelMap = fullDmxMap[channel] || fullDmxMap[String(channel)];
    if (!channelMap) {
        return [];
    }
    const entry = channelMap[universe] || channelMap[String(universe)];
    if (!entry) {
        return [];
    }
    // Compatibilidad: API nueva = lista; antigua = objeto único
    if (Array.isArray(entry)) {
        return entry.filter(Boolean);
    }
    return entry.fixtureName ? [entry] : [];
}

function matchesSearch(occupants, searchInput) {
    if (!searchInput) {
        return true;
    }
    return occupants.some(entry =>
        (entry.fixtureName || '').toLowerCase().includes(searchInput) ||
        (entry.fixtureModel || '').toLowerCase().includes(searchInput) ||
        (entry.channelName || '').toLowerCase().includes(searchInput) ||
        String(entry.fixtureId).includes(searchInput) ||
        String(entry.channel).includes(searchInput)
    );
}

function renderCell(occupants) {
    if (!occupants.length) {
        return '<td class="empty-channel">-</td>';
    }

    const isOverlap = occupants.length > 1;
    const cls = isOverlap ? 'cell-overlap' : 'cell-ok';
    let inner = occupants.map(entry => {
        const channelName = entry.channelName
            ? `<div class="channel-name">${escapeHtml(entry.channelName)}</div>`
            : '';
        return `<div class="occupant">
            <div class="fixture-name">${escapeHtml(entry.fixtureName)} <span style="opacity:.7">#${entry.fixtureId}</span></div>
            ${channelName}
        </div>`;
    }).join('');

    if (isOverlap) {
        inner += `<div class="overlap-tag">${occupants.length} FIXTURES</div>`;
    }

    return `<td class="${cls}">${inner}</td>`;
}

function renderTable() {
    const searchInput = document.getElementById('searchInput').value.toLowerCase().trim();
    const thead = document.getElementById('tableHead');
    let headerRow = '<tr><th>Canal</th>';
    for (let u = 1; u <= maxUniverses; u++) {
        headerRow += `<th>Universo ${u}</th>`;
    }
    headerRow += '</tr>';
    thead.innerHTML = headerRow;

    const tbody = document.getElementById('tableBody');
    let tableRows = '';
    let visibleRows = 0;

    for (let channel = 1; channel <= maxChannels; channel++) {
        let rowHasData = false;
        let rowHasOverlap = false;
        let rowMatchesSearch = !searchInput;
        let cells = '';

        for (let universe = 1; universe <= maxUniverses; universe++) {
            const occupants = getOccupants(channel, universe);
            if (occupants.length) {
                rowHasData = true;
            }
            if (occupants.length > 1) {
                rowHasOverlap = true;
            }
            if (matchesSearch(occupants, searchInput)) {
                rowMatchesSearch = true;
            }
            cells += renderCell(occupants);
        }

        if (searchInput && !rowMatchesSearch) {
            continue;
        }
        if (viewMode === 'used' && !rowHasData) {
            continue;
        }
        if (viewMode === 'overlaps' && !rowHasOverlap) {
            continue;
        }

        const rowCls = rowHasOverlap ? ' class="row-overlap"' : '';
        tableRows += `<tr${rowCls}><td>${channel}</td>${cells}</tr>`;
        visibleRows++;
    }

    if (!visibleRows) {
        tbody.innerHTML = `<tr><td colspan="${maxUniverses + 1}" class="empty">No se encontraron canales</td></tr>`;
    } else {
        tbody.innerHTML = tableRows;
    }
}

function exportToCSV() {
    if (!fullDmxMap || Object.keys(fullDmxMap).length === 0) {
        alert('No hay datos para exportar');
        return;
    }

    let csv = 'Canal';
    for (let u = 1; u <= maxUniverses; u++) {
        csv += `,Universo ${u}`;
    }
    csv += ',Solape\n';

    for (let channel = 1; channel <= maxChannels; channel++) {
        csv += channel;
        let anyOverlap = false;

        for (let universe = 1; universe <= maxUniverses; universe++) {
            const occupants = getOccupants(channel, universe);
            if (occupants.length > 1) {
                anyOverlap = true;
            }
            if (occupants.length) {
                let cellValue = occupants.map(entry => {
                    let part = `${entry.fixtureName}#${entry.fixtureId}`;
                    if (entry.channelName) {
                        part += ` (${entry.channelName})`;
                    }
                    return part;
                }).join(' | ');
                cellValue = cellValue.replace(/"/g, '""');
                if (cellValue.includes(',') || cellValue.includes('"') || cellValue.includes('\n')) {
                    cellValue = `"${cellValue}"`;
                }
                csv += `,${cellValue}`;
            } else {
                csv += ',-';
            }
        }

        csv += anyOverlap ? ',SI\n' : ',NO\n';
    }

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `dmx-map-${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

document.getElementById('searchInput').addEventListener('input', () => {
    renderFixtureList();
    renderTable();
});

document.getElementById('fixtureTypeFilter').addEventListener('change', renderFixtureList);

document.getElementById('viewModes').addEventListener('click', (event) => {
    const btn = event.target.closest('.mode-btn');
    if (!btn) {
        return;
    }
    viewMode = btn.dataset.mode;
    document.querySelectorAll('.mode-btn').forEach(button => {
        const active = button === btn;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });
    renderTable();
});

loadDmxMap();
setInterval(loadDmxMap, 30000);
