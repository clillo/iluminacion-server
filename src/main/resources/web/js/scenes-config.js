const ROBOTIC_SUBTYPE = 'robotic.position.static';
const table = document.getElementById('scenesTable');
const tableBody = document.getElementById('tableBody');
const sceneFilter = document.getElementById('subTypeFilter');
const sceneCount = document.getElementById('sceneCount');
const sceneRowTemplate = document.getElementById('sceneRowTemplate');
const refreshButton = document.getElementById('refreshScenes');
const editModal = document.getElementById('editModal');
const editForm = document.getElementById('editForm');
const saveButton = document.getElementById('saveScene');
const editMessage = document.getElementById('editMessage');

let scenes = [];
let currentEditingScene = null;
let editRequest = 0;
let messageTimer;

async function loadScenes() {
    refreshButton.disabled = sceneFilter.disabled = true;
    table.setAttribute('aria-busy', 'true');
    sceneCount.textContent = '';
    showTableState('Cargando escenas…');

    try {
        const response = await fetch('/api/scenes');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        scenes = data.scenes || [];
        renderTable();
    } catch (error) {
        console.error('Error cargando escenas:', error);
        scenes = [];
        showTableState('No se pudo cargar la lista de escenas.');
    } finally {
        refreshButton.disabled = sceneFilter.disabled = false;
        table.removeAttribute('aria-busy');
    }
}

function showTableState(message) {
    tableBody.replaceChildren();
    const row = tableBody.insertRow();
    row.className = 'state-row';
    row.setAttribute('role', 'row');
    const cell = row.insertCell();
    cell.setAttribute('role', 'cell');
    cell.colSpan = 6;
    cell.textContent = message;
}

function renderTable() {
    const subType = sceneFilter.value;
    const visibleScenes = subType ? scenes.filter(scene => scene.subType === subType) : scenes;
    const count = visibleScenes.length;
    sceneCount.textContent = count === 1 ? '1 escena' : `${count} escenas`;

    if (!count) {
        showTableState(subType ? 'No hay escenas con este subtipo.' : 'No hay escenas disponibles.');
        return;
    }

    const rows = document.createDocumentFragment();
    for (const scene of visibleScenes) {
        const row = sceneRowTemplate.content.cloneNode(true);
        const robotic = scene.subType === ROBOTIC_SUBTYPE;
        row.querySelector('.scene-id').textContent = scene.id;
        row.querySelector('.scene-name').textContent = scene.name || '—';
        row.querySelector('.scene-path').textContent = scene.path || '—';
        row.querySelector('.points-value').textContent = scene.pointCount || 0;

        const badge = row.querySelector('.subtype-badge');
        badge.textContent = robotic ? 'Robótica estática' : (scene.subType || '—');
        badge.classList.toggle('static-type', robotic);
        badge.classList.toggle('no-type', !scene.subType);

        if (robotic) {
            const link = row.querySelector('.position-btn');
            link.href = `/scene-position-edit.html?id=${scene.id}`;
            link.hidden = false;
        } else {
            const button = row.querySelector('.edit-btn');
            button.addEventListener('click', () => editScene(scene.id));
            button.hidden = false;
        }
        rows.append(row);
    }
    tableBody.replaceChildren(rows);
}

async function editScene(sceneId) {
    const request = ++editRequest;
    try {
        const response = await fetch(`/api/scenes/${sceneId}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const scene = await response.json();
        if (request !== editRequest) return;

        document.getElementById('editId').value = scene.id;
        document.getElementById('editName').value = scene.name || '';
        document.getElementById('editPath').value = scene.path || '';
        document.getElementById('editSubType').value = scene.subType || '';
        currentEditingScene = scene;
        editMessage.hidden = true;
        saveButton.disabled = false;
        if (!editModal.open) editModal.showModal();
    } catch (error) {
        if (request !== editRequest) return;
        console.error('Error cargando escena:', error);
        showMessage('No se pudo cargar la escena.', 'error');
    }
}

editForm.addEventListener('submit', async event => {
    event.preventDefault();
    const scene = currentEditingScene;
    if (!scene || saveButton.disabled) return;

    const updateData = {
        name: document.getElementById('editName').value,
        subType: document.getElementById('editSubType').value || null
    };
    saveButton.disabled = true;
    editMessage.hidden = true;

    try {
        const response = await fetch(`/api/scenes/${scene.id}/update`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updateData)
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudo guardar la escena.');

        if (currentEditingScene === scene) editModal.close();
        showMessage('Escena actualizada correctamente.', 'success');
        loadScenes();
    } catch (error) {
        console.error('Error actualizando escena:', error);
        const message = error.message || 'No se pudo guardar la escena.';
        if (currentEditingScene === scene && editModal.open) {
            editMessage.textContent = message;
            editMessage.hidden = false;
        } else {
            showMessage(message, 'error');
        }
    } finally {
        if (currentEditingScene === scene) saveButton.disabled = false;
    }
});

function showMessage(text, type) {
    const message = document.getElementById('message');
    message.textContent = text;
    message.className = `message ${type}`;
    message.hidden = false;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => { message.hidden = true; }, 4000);
}

for (const id of ['closeEdit', 'cancelEdit']) {
    document.getElementById(id).addEventListener('click', () => editModal.close());
}
editModal.addEventListener('close', () => { currentEditingScene = null; });
editModal.addEventListener('click', event => {
    if (event.target === editModal) editModal.close();
});

const requestedSubType = new URLSearchParams(window.location.search).get('subType');
if (Array.from(sceneFilter.options).some(option => option.value === requestedSubType)) {
    sceneFilter.value = requestedSubType;
}
sceneFilter.addEventListener('change', renderTable);
refreshButton.addEventListener('click', loadScenes);
loadScenes();
