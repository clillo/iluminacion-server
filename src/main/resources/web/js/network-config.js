const interfaceList = document.getElementById('interfacesList');
const interfaceTemplate = document.getElementById('interfaceTemplate');
const currentIp = document.getElementById('currentArtNetIp');
const refreshButton = document.getElementById('refreshInterfaces');
const saveMessage = document.getElementById('saveMessage');

let interfaces = [];
let currentArtNetIp = null;
let busy = false;
let messageTimer;

function showCurrentIp(ip) {
    currentArtNetIp = ip;
    currentIp.textContent = ip || 'IP no disponible';
    currentIp.classList.toggle('unavailable', !ip);
}

function showInterfaceState(text, className) {
    const message = document.createElement('p');
    message.className = className;
    message.textContent = text;
    interfaceList.replaceChildren(message);
}

async function loadNetwork() {
    if (busy) return;
    busy = refreshButton.disabled = true;
    showInterfaceState('Cargando interfaces…', 'loading');

    try {
        const [configResult, interfacesResult] = await Promise.allSettled([
            getNetworkJson('/api/external-config'),
            getNetworkJson('/api/network/interfaces')
        ]);

        if (configResult.status === 'fulfilled') showCurrentIp(configResult.value.artNet?.ipAddress);
        else {
            showCurrentIp(null);
            console.error('Error cargando configuración:', configResult.reason);
        }

        interfaces = interfacesResult.status === 'fulfilled' ? (interfacesResult.value.interfaces || []) : [];
        if (interfacesResult.status === 'rejected') {
            showInterfaceState('No se pudieron cargar las interfaces de red.', 'empty');
            console.error('Error cargando interfaces:', interfacesResult.reason);
        } else if (!interfaces.length) {
            showInterfaceState('No hay interfaces de red cableadas con una dirección IPv4.', 'empty');
        } else {
            renderInterfaces();
        }
    } finally {
        busy = refreshButton.disabled = false;
    }
}

async function getNetworkJson(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

function renderInterfaces() {
    const cards = document.createDocumentFragment();
    for (const iface of interfaces) {
        const card = interfaceTemplate.content.cloneNode(true);
        const heading = card.querySelector('.interface-name');
        heading.textContent = iface.displayName || iface.name;
        const state = card.querySelector('.interface-state');
        state.textContent = iface.isUp ? 'Activa' : 'Inactiva';
        state.classList.toggle('up', iface.isUp);
        card.querySelector('.interface-ip').textContent = iface.ipAddress;
        card.querySelector('.interface-device').textContent = iface.name;
        card.querySelector('.interface-mask').textContent = iface.subnetMask || '';
        card.querySelector('.mask-field').hidden = !iface.subnetMask;
        card.querySelector('.interface-mac').textContent = iface.macAddress || '';
        card.querySelector('.mac-field').hidden = !iface.macAddress;

        const button = card.querySelector('.select-btn');
        button.dataset.ip = iface.ipAddress;
        button.addEventListener('click', () => selectInterface(iface.ipAddress));
        cards.append(card);
    }
    interfaceList.replaceChildren(cards);
    updateInterfaceSelection(false);
}

function updateInterfaceSelection(pending) {
    for (const button of interfaceList.querySelectorAll('.select-btn')) {
        const active = button.dataset.ip === currentArtNetIp;
        button.closest('.interface-card').classList.toggle('selected', active);
        button.classList.toggle('selected', active);
        button.disabled = active || pending;
        button.textContent = active ? 'En uso para Art-Net' : 'Usar para Art-Net';
    }
}

async function selectInterface(ip) {
    if (busy || ip === currentArtNetIp) return;
    busy = refreshButton.disabled = true;
    updateInterfaceSelection(true);
    try {
        const response = await fetch('/api/external-config/artnet-ip', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ipAddress: ip })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudo guardar la dirección.');

        showCurrentIp(ip);
        showSaveMessage(`IP de Art-Net actualizada a ${ip}.`);
    } catch (error) {
        console.error('Error al guardar IP:', error);
        showSaveMessage(error.message || 'No se pudo guardar la configuración.', true);
    } finally {
        busy = refreshButton.disabled = false;
        updateInterfaceSelection(false);
    }
}

function showSaveMessage(text, error = false) {
    clearTimeout(messageTimer);
    saveMessage.classList.toggle('error', error);
    saveMessage.textContent = text;
    saveMessage.hidden = false;
    if (!error) messageTimer = setTimeout(() => { saveMessage.hidden = true; }, 4000);
}

refreshButton.addEventListener('click', loadNetwork);
loadNetwork();
