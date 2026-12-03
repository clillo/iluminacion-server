const storageKey = 'iluminacion.visualizador.trusses';
const sides = ['a', 'b'];

function loadLayout() {
    try {
        return JSON.parse(localStorage.getItem(storageKey));
    } catch {
        return null;
    }
}

function railPositions(ids, side) {
    const spacing = 15 / Math.max(1, ids.length - 1);
    return ids.map((id, index) => [id, {
        side, position: index + 1, spacing, x: ids.length === 1 ? 0 : -7.5 + spacing * index
    }]);
}

export class TrussLayout {
    constructor(panel, onChange) {
        const saved = loadLayout();
        this.onChange = onChange;
        this.mode = panel.querySelector('#trussMode');
        this.columns = panel.querySelector('#trussColumns');
        this.count = panel.querySelector('#trussCount');
        this.lists = { a: panel.querySelector('#trussFixturesA'), b: panel.querySelector('#trussFixturesB') };
        this.fixtures = new Map();
        this.positions = new Map();
        this.mode.value = saved?.mode === 'single' ? 'single' : 'dual';
        this.rows = {a: [], b: []};
        const assigned = new Set();
        for (const side of sides) {
            if (!Array.isArray(saved?.rows?.[side])) continue;
            for (const id of saved.rows[side]) {
                if (Number.isInteger(id) && !assigned.has(id)) {
                    this.rows[side].push(id);
                    assigned.add(id);
                }
            }
        }
        this.mode.addEventListener('change', () => this.update());
    }

    get dual() {
        return this.mode.value === 'dual';
    }

    setFixtures(fixtures) {
        this.fixtures = new Map(fixtures.map(fixture => [fixture.id, fixture]));
        const assigned = new Set([...this.rows.a, ...this.rows.b]);
        const counts = this.visibleRows().map(row => row.length);
        for (const id of this.fixtures.keys()) {
            if (assigned.has(id)) continue;
            const rail = counts[0] <= counts[1] ? 0 : 1;
            this.rows[sides[rail]].push(id);
            counts[rail]++;
        }
        this.mode.disabled = !fixtures.length;
        this.render();
    }

    visibleRows() {
        return sides.map(side => this.rows[side].filter(id => this.fixtures.has(id)));
    }

    update() {
        try {
            localStorage.setItem(storageKey, JSON.stringify({ mode: this.mode.value, rows: this.rows }));
        } catch {
            // La sesión continúa con la distribución actual si no hay almacenamiento habilitado.
        }
        this.render();
        this.onChange();
    }

    render() {
        const [a, b] = this.visibleRows();
        this.count.textContent = this.dual ? `A ${a.length} · B ${b.length}` : `${this.fixtures.size} fixtures`;
        this.columns.hidden = !this.dual;
        this.positions = new Map(this.dual ? [...railPositions(a, 'a'), ...railPositions(b, 'b')] :
            railPositions([...this.fixtures.keys()], 'a'));
        if (!this.dual) return;
        for (const [side, ids] of [['a', a], ['b', b]]) {
            if (ids.length) {
                this.lists[side].replaceChildren(...ids.map((id, index) => this.fixtureRow(side, ids, id, index)));
            } else {
                const item = document.createElement('li');
                item.className = 'truss-empty';
                item.textContent = 'Sin fixtures asignados';
                this.lists[side].replaceChildren(item);
            }
        }
    }

    fixtureRow(side, ids, id, index) {
        const row = document.createElement('li');
        row.className = 'truss-fixture';
        row.dataset.fixture = id;
        const label = document.createElement('span');
        label.textContent = this.fixtures.get(id).name || `Fixture #${id}`;
        row.append(label);

        for (const [delta, icon, direction] of [[-1, '←', 'izquierda'], [1, '→', 'derecha']]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'control-btn';
            button.dataset.move = delta;
            button.setAttribute('aria-label', `Mover ${label.textContent} a la ${direction}`);
            button.textContent = icon;
            const neighbor = ids[index + delta];
            button.disabled = neighbor === undefined;
            button.addEventListener('click', () => {
                const list = this.rows[side];
                const from = list.indexOf(id);
                const to = list.indexOf(neighbor);
                [list[from], list[to]] = [list[to], list[from]];
                this.update();
                this.focusFixture(id, delta);
            });
            row.append(button);
        }

        const select = document.createElement('select');
        select.setAttribute('aria-label', `Truss de ${label.textContent}`);
        select.replaceChildren(new Option('A', 'a'), new Option('B', 'b'));
        select.value = side;
        select.addEventListener('change', () => {
            this.rows[side].splice(this.rows[side].indexOf(id), 1);
            this.rows[select.value].push(id);
            this.update();
            this.focusFixture(id);
        });
        row.append(select);
        return row;
    }

    focusFixture(id, delta) {
        const side = this.positions.get(id).side;
        const row = this.lists[side].querySelector(`[data-fixture="${id}"]`);
        const move = row.querySelector(`[data-move="${delta}"]:not(:disabled)`);
        (move ?? row.querySelector('select')).focus({ preventScroll: true });
    }
}
