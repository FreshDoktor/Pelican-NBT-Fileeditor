// The tree of the NBT editor page. Runs inside @script of the page, right after nbt.js, so $wire is the page.
//
// The document stays out of Alpine, its reactive proxies would crawl through every tag: Alpine only knows
// the toolbar and the panels. The rows are drawn by hand, and only those in view, so a file with a hundred
// thousand tags opens as fast as a small one. Everything from a file reaches the page as textContent.

const ROW_HEIGHT = 28; // same as .nbt-row
const OVERSCAN = 12; // rows drawn outside of the view, so scrolling doesn't show gaps
const MAX_UNDO = 500;

const TYPE_LABELS = {
    [Nbt.BYTE]: 'B', [Nbt.SHORT]: 'S', [Nbt.INT]: 'I', [Nbt.LONG]: 'L', [Nbt.FLOAT]: 'F', [Nbt.DOUBLE]: 'D',
    [Nbt.BYTE_ARRAY]: 'B[]', [Nbt.STRING]: 'T', [Nbt.LIST]: '[ ]', [Nbt.COMPOUND]: '{ }', [Nbt.INT_ARRAY]: 'I[]', [Nbt.LONG_ARRAY]: 'L[]',
};

const NEW_TAG_TYPES = [
    Nbt.COMPOUND, Nbt.LIST, Nbt.STRING, Nbt.BYTE, Nbt.SHORT, Nbt.INT, Nbt.LONG, Nbt.FLOAT, Nbt.DOUBLE, Nbt.BYTE_ARRAY, Nbt.INT_ARRAY, Nbt.LONG_ARRAY,
];

function translate(text, values = {}) {
    return Object.entries(values).reduce((result, [key, value]) => result.replaceAll(':' + key, value), text ?? '');
}

function notify(title, body, status) {
    if (window.FilamentNotification) {
        new window.FilamentNotification().title(title).body(body ?? '')[status]().send();
    }
}

function formatBytes(bytes) {
    return bytes < 1024 * 1024 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function isTyping(element) {
    return element?.tagName === 'INPUT' || element?.tagName === 'TEXTAREA' || element?.tagName === 'SELECT';
}

Alpine.data('nbtEditor', (config) => {
    const S = config.strings;

    let document_ = null;
    let rows = [];
    let expanded = new WeakSet();
    let selection = null; // { tag } or, for an entry of an array, { array, index }
    let editing = null; // { field: 'name' | 'value', input }
    let clipboard = null;
    let undoStack = [];
    let redoStack = [];
    let nextCommand = 1;
    let baseCommand = 0; // the last command that fell off the undo stack
    let savedCommand = 0;
    let matches = [];
    let matchedTags = new WeakSet();
    let modified = null;
    let observer = null;
    let ui = null;

    const typeName = (type) => S.types[type];

    function errorText(error) {
        if (!(error instanceof Nbt.NbtError)) {
            console.error('[nbt-editor]', error);

            return S.errors.unexpected;
        }

        const text = translate(S.errors[error.message], error.params);

        return error.params.line ? translate(S.errors.at_line, { text, line: error.params.line }) : text;
    }

    /** What a row shows as its value, and the class that colors it. */
    function describe(tag) {
        if (tag.type === Nbt.COMPOUND) {
            return [translate(tag.value.length === 1 ? S.entry : S.entries, { count: tag.value.length }), 'nbt-v-muted'];
        }

        if (tag.type === Nbt.LIST) {
            const of = tag.value.length ? typeName(tag.elementType) : '';

            return [translate(tag.value.length ? S.list_of : S.empty_list, { count: tag.value.length, type: of }), 'nbt-v-muted'];
        }

        if (Nbt.isArray(tag.type)) {
            return [translate(S.list_of, { count: tag.value.length, type: typeName(Nbt.ARRAYS[tag.type].element) }), 'nbt-v-muted'];
        }

        if (tag.type === Nbt.STRING) {
            return [tag.value.length > 300 ? tag.value.slice(0, 300) + '…' : tag.value, 'nbt-v-string'];
        }

        return [Nbt.formatNumber(tag.type, tag.value), 'nbt-v-number'];
    }

    const isExpandable = (tag) => Nbt.isContainer(tag.type) || Nbt.isArray(tag.type);

    function buildRows() {
        rows = [];

        const visit = (tag, parent, index, depth, up) => {
            const row = { tag, parent, index, depth, up };

            rows.push(row);

            if (!expanded.has(tag)) {
                return;
            }

            if (Nbt.isContainer(tag.type)) {
                tag.value.forEach((child, childIndex) => visit(child, tag, childIndex, depth + 1, row));
            } else if (Nbt.isArray(tag.type)) {
                for (let i = 0; i < tag.value.length; i++) {
                    rows.push({ array: tag, index: i, depth: depth + 1, up: row });
                }
            }
        };

        visit(document_.root, null, 0, 0, null);
    }

    const isSelected = (row) => selection !== null && (row.array
        ? selection.array === row.array && selection.index === row.index
        : selection.tag === row.tag);

    const selectedIndex = () => rows.findIndex(isSelected);

    const selectedRow = () => rows[selectedIndex()] ?? null;

    function element(tagName, className, text) {
        const node = document.createElement(tagName);

        node.className = className;

        if (text !== undefined) {
            node.textContent = text;
        }

        return node;
    }

    function renderInput(row, field, value) {
        const input = element('input', 'nbt-input');

        input.value = value;
        input.spellcheck = false;
        input.setAttribute('aria-label', field === 'name' ? S.name : S.value);
        input.addEventListener('click', (event) => event.stopPropagation());
        input.addEventListener('keydown', (event) => {
            event.stopPropagation();

            if (event.key === 'Enter') {
                finishEdit(true);
            } else if (event.key === 'Escape') {
                finishEdit(false);
            }
        });
        input.addEventListener('blur', () => finishEdit(true));

        editing.input = input;

        return input;
    }

    function renderRow(row, index) {
        const node = element('div', 'nbt-row');
        const selected = isSelected(row);
        const editingName = selected && editing?.field === 'name';
        const editingValue = selected && editing?.field === 'value';

        node.dataset.index = index;
        node.classList.toggle('nbt-selected', selected);
        node.style.paddingLeft = `${row.depth * 1.25 + 0.25}rem`;

        const guides = element('span', 'nbt-guides');

        guides.style.width = `${row.depth * 1.25}rem`;
        node.append(guides);

        if (row.array) {
            const { element: type } = Nbt.ARRAYS[row.array.type];

            node.append(
                element('span', 'nbt-caret-space'),
                element('span', `nbt-badge nbt-t-${type}`, TYPE_LABELS[type]),
                element('span', 'nbt-index', row.index),
                editingValue
                    ? renderInput(row, 'value', String(row.array.value[row.index]))
                    : element('span', 'nbt-value nbt-v-number', String(row.array.value[row.index])),
            );
        } else {
            const { tag } = row;
            const expandable = isExpandable(tag);

            if (expandable) {
                const caret = element('button', 'nbt-caret', '▸');

                caret.type = 'button';
                caret.dataset.toggle = '';
                caret.tabIndex = -1;
                caret.classList.toggle('nbt-open', expanded.has(tag));
                node.append(caret);
            } else {
                node.append(element('span', 'nbt-caret-space'));
            }

            node.append(element('span', `nbt-badge nbt-t-${tag.type}`, TYPE_LABELS[tag.type]));
            node.classList.toggle('nbt-match', matchedTags.has(tag));

            if (editingName) {
                node.append(renderInput(row, 'name', tag.name ?? ''));
            } else if (tag.name !== null) {
                // Most files leave the root without a name.
                node.append(element('span', 'nbt-name', tag.name === '' ? (row.parent ? S.no_name : config.fileName) : tag.name));
            } else {
                node.append(element('span', 'nbt-index', row.index));
            }

            if (editingValue) {
                node.append(renderInput(row, 'value', tag.type === Nbt.STRING ? tag.value : Nbt.formatNumber(tag.type, tag.value)));
            } else {
                const [text, className] = describe(tag);

                node.append(element('span', `nbt-value ${className}`, text));
            }
        }

        if (ui.canSave) {
            const menu = element('button', 'nbt-more', '⋮');

            menu.type = 'button';
            menu.dataset.menu = '';
            menu.tabIndex = -1;
            menu.title = S.actions;
            node.append(menu);
        }

        return node;
    }

    function render() {
        const viewport = ui.$refs.viewport;

        ui.$refs.spacer.style.height = `${rows.length * ROW_HEIGHT}px`;

        const first = Math.max(0, Math.floor(viewport.scrollTop / ROW_HEIGHT) - OVERSCAN);
        const last = Math.min(rows.length, Math.ceil((viewport.scrollTop + viewport.clientHeight) / ROW_HEIGHT) + OVERSCAN);

        ui.$refs.content.style.transform = `translateY(${first * ROW_HEIGHT}px)`;
        ui.$refs.content.replaceChildren(...rows.slice(first, last).map((row, offset) => renderRow(row, first + offset)));

        if (editing?.input && !editing.input.isConnected) {
            editing = null;
        } else if (editing?.input && document.activeElement !== editing.input) {
            editing.input.focus();
            editing.input.select();
        }
    }

    function scrollToRow(index) {
        const viewport = ui.$refs.viewport;
        const top = index * ROW_HEIGHT;

        if (top < viewport.scrollTop) {
            viewport.scrollTop = top;
        } else if (top + ROW_HEIGHT > viewport.scrollTop + viewport.clientHeight) {
            viewport.scrollTop = top + ROW_HEIGHT - viewport.clientHeight;
        }
    }

    function refresh() {
        buildRows();
        render();
        syncPanel();
    }

    function pathOf(row) {
        let path = '';

        for (let current = row; current.up; current = current.up) {
            const isName = !current.array && current.parent.type === Nbt.COMPOUND;

            path = (isName ? `.${current.tag.name}` : `[${current.index}]`) + path;
        }

        return path.replace(/^./, '') || '/';
    }

    /** The panel next to the tree, a copy of the selected tag the inputs can work on. */
    function syncPanel() {
        const row = selectedRow();

        if (!row) {
            ui.detail = null;

            return;
        }

        const { tag } = row;
        const type = row.array ? Nbt.ARRAYS[row.array.type].element : tag.type;
        const scalar = row.array || tag.type === Nbt.STRING || Nbt.isNumber(tag.type);

        ui.detail = {
            path: pathOf(row),
            type,
            typeName: typeName(type),
            canConvert: !row.array && Nbt.isNumber(type) && row.parent?.type === Nbt.COMPOUND,
            hasName: !row.array && tag.name !== null && row.parent !== null,
            name: row.array ? '' : tag.name ?? '',
            hasValue: Boolean(scalar),
            multiline: type === Nbt.STRING,
            value: !scalar ? '' : row.array ? String(row.array.value[row.index]) : tag.type === Nbt.STRING ? tag.value : Nbt.formatNumber(tag.type, tag.value),
            summary: scalar ? '' : describe(tag)[0],
            canSnbt: !row.array,
            error: '',
        };
    }

    function select(target, scroll = true) {
        selection = target;

        const index = selectedIndex();

        if (scroll && index >= 0) {
            scrollToRow(index);
        }

        render();
        syncPanel();
    }

    function selectRow(row) {
        select(row.array ? { array: row.array, index: row.index } : { tag: row.tag });
    }

    const topCommand = () => undoStack.at(-1)?.id ?? baseCommand;

    function afterChange() {
        ui.dirty = topCommand() !== savedCommand;
        ui.canUndo = undoStack.length > 0;
        ui.canRedo = redoStack.length > 0;
        clearMatches();
        refresh();
    }

    function run(redo, undo) {
        redo();

        undoStack.push({ id: nextCommand++, redo, undo });
        redoStack = [];

        if (undoStack.length > MAX_UNDO) {
            baseCommand = undoStack.shift().id;
        }

        afterChange();
    }

    function undo() {
        const command = undoStack.pop();

        if (command) {
            command.undo();
            redoStack.push(command);
            afterChange();
        }
    }

    function redo() {
        const command = redoStack.pop();

        if (command) {
            command.redo();
            undoStack.push(command);
            afterChange();
        }
    }

    function setField(tag, field, value) {
        const before = tag[field];

        run(() => { tag[field] = value; }, () => { tag[field] = before; });
    }

    function parseValue(row, text) {
        if (row.array) {
            return Nbt.parseNumber(Nbt.ARRAYS[row.array.type].element, text);
        }

        return row.tag.type === Nbt.STRING ? text : Nbt.parseNumber(row.tag.type, text);
    }

    function applyValue(row, text) {
        const value = parseValue(row, text);

        if (row.array) {
            const before = row.array.value[row.index];

            if (before !== value) {
                run(() => { row.array.value[row.index] = value; }, () => { row.array.value[row.index] = before; });
            }
        } else if (!Object.is(row.tag.value, value)) {
            setField(row.tag, 'value', value);
        }
    }

    function applyName(row, name) {
        if (row.parent.value.some((other) => other !== row.tag && other.name === name)) {
            throw new Nbt.NbtError('duplicate_name', { name });
        }

        if (row.tag.name !== name) {
            setField(row.tag, 'name', name);
        }
    }

    function startEdit(field) {
        const row = selectedRow();

        if (!row || !ui.canSave) {
            return;
        }

        if (field === 'name' && (row.array || !ui.detail?.hasName)) {
            return;
        }

        if (field === 'value') {
            if (!ui.detail?.hasValue) {
                return;
            }

            // A line of text can't hold line breaks, the panel can.
            if (row.tag?.type === Nbt.STRING && row.tag.value.includes('\n')) {
                ui.$refs.panelValue?.focus();

                return;
            }
        }

        editing = { field };
        render();
    }

    function finishEdit(apply) {
        if (!editing) {
            return;
        }

        const { field, input } = editing;
        const row = selectedRow();

        editing = null;

        if (apply && row && input) {
            try {
                if (field === 'name') {
                    applyName(row, input.value);
                } else {
                    applyValue(row, input.value);
                }
            } catch (error) {
                notify(S.invalid_value, errorText(error), 'danger');
            }
        }

        render();
        ui.$refs.viewport.focus({ preventScroll: true });
    }

    function uniqueName(compound, base) {
        const taken = new Set(compound.value.map((tag) => tag.name));
        let name = base;

        for (let i = 2; taken.has(name); i++) {
            name = `${base}_${i}`;
        }

        return name;
    }

    /** Puts a tag into a compound or list, returns false when a list can't hold it. */
    function insert(container, index, tag) {
        const isList = container.type === Nbt.LIST;

        if (isList && container.value.length > 0 && tag.type !== container.elementType) {
            notify(S.invalid_value, translate(S.errors.wrong_list_type, { type: typeName(container.elementType) }), 'warning');

            return false;
        }

        const entry = { ...tag, name: isList ? null : uniqueName(container, tag.name ?? 'new_tag') };
        const elementType = container.elementType;

        run(() => {
            container.value.splice(index, 0, entry);

            if (isList) {
                container.elementType = entry.type;
            }
        }, () => {
            container.value.splice(index, 1);

            if (isList) {
                container.elementType = elementType;
            }
        });

        expanded.add(container);
        buildRows();
        select({ tag: entry });

        return true;
    }

    function addTag(row, type) {
        const inside = !row.array && Nbt.isContainer(row.tag.type);
        const container = inside ? row.tag : row.parent;
        const index = inside ? container.value.length : row.index + 1;
        const tag = Nbt.createTag(type, 'new_tag');

        if (insert(container, index, tag) && container.type === Nbt.COMPOUND) {
            startEdit('name');
        }
    }

    function resizeArray(tag, build) {
        const before = tag.value;
        const after = build(before);

        run(() => { tag.value = after; }, () => { tag.value = before; });
    }

    function addArrayEntry(row) {
        const tag = row.array ?? row.tag;
        const index = row.array ? row.index + 1 : tag.value.length;

        resizeArray(tag, (values) => {
            const grown = new values.constructor(values.length + 1);

            grown.set(values.subarray(0, index));
            grown.set(values.subarray(index), index + 1);

            return grown;
        });

        expanded.add(tag);
        buildRows();
        select({ array: tag, index });
    }

    function remove(row) {
        if (row.array) {
            const { array, index } = row;

            resizeArray(array, (values) => {
                const shrunk = new values.constructor(values.length - 1);

                shrunk.set(values.subarray(0, index));
                shrunk.set(values.subarray(index + 1), index);

                return shrunk;
            });

            select(array.value.length ? { array, index: Math.min(index, array.value.length - 1) } : { tag: array });

            return;
        }

        if (!row.parent) {
            return;
        }

        const { parent, index, tag } = row;

        run(() => parent.value.splice(index, 1), () => parent.value.splice(index, 0, tag));

        const neighbor = parent.value[Math.min(index, parent.value.length - 1)];

        select({ tag: neighbor ?? parent });
    }

    function duplicate(row) {
        if (!row.array && row.parent) {
            insert(row.parent, row.index + 1, Nbt.clone(row.tag));
        }
    }

    function move(row, delta) {
        const target = row.index + delta;

        if (row.array || !row.parent || target < 0 || target >= row.parent.value.length) {
            return;
        }

        const { parent, index } = row;
        const swap = () => {
            [parent.value[index], parent.value[target]] = [parent.value[target], parent.value[index]];
        };

        run(swap, swap);
    }

    function convert(row, type) {
        const { tag } = row;
        const { type: oldType, value: oldValue } = tag;
        let value;

        if (Nbt.isInteger(type)) {
            const whole = typeof oldValue === 'bigint' ? oldValue : BigInt(Number.isFinite(oldValue) ? Math.trunc(oldValue) : 0);

            value = Nbt.parseNumber(type, String(whole));
        } else {
            value = type === Nbt.FLOAT ? Math.fround(Number(oldValue)) : Number(oldValue);
        }

        run(() => { tag.type = type; tag.value = value; }, () => { tag.type = oldType; tag.value = oldValue; });
    }

    function replace(row, replacement) {
        const { tag, parent, index } = row;
        const entry = { ...replacement, name: tag.name };

        if (parent?.type === Nbt.LIST && parent.value.length > 1 && entry.type !== parent.elementType) {
            throw new Nbt.NbtError('wrong_list_type', { type: typeName(parent.elementType) });
        }

        if (!parent && !Nbt.isContainer(entry.type)) {
            throw new Nbt.NbtError('root_type');
        }

        const elementType = parent?.elementType;

        run(() => {
            if (parent) {
                parent.value[index] = entry;

                if (parent.type === Nbt.LIST) {
                    parent.elementType = entry.type;
                }
            } else {
                document_.root = entry;
            }
        }, () => {
            if (parent) {
                parent.value[index] = tag;

                if (parent.type === Nbt.LIST) {
                    parent.elementType = elementType;
                }
            } else {
                document_.root = tag;
            }
        });

        expanded.add(entry);
        buildRows();
        select({ tag: entry });
    }

    function copy(row) {
        if (row.array) {
            return;
        }

        clipboard = { name: row.tag.name, snbt: Nbt.stringify(row.tag) };
        navigator.clipboard?.writeText(clipboard.snbt).catch(() => {});
        notify(S.copied, null, 'success');
    }

    function paste(row, text) {
        try {
            // What the editor copied itself keeps its name, the text on the clipboard has none.
            const fromEditor = clipboard !== null && clipboard.snbt === text.trim();
            const tag = { ...Nbt.parseSnbt(text), name: fromEditor ? clipboard.name : null };
            const inside = !row.array && Nbt.isContainer(row.tag.type);
            const container = inside ? row.tag : row.parent;

            if (container) {
                insert(container, inside ? container.value.length : row.index + 1, tag);
            }
        } catch (error) {
            notify(S.invalid_value, errorText(error), 'danger');
        }
    }

    function collectMatches(query) {
        const needle = query.toLowerCase();
        const found = [];

        const visit = (tag, trail) => {
            const value = tag.type === Nbt.STRING ? tag.value : Nbt.isNumber(tag.type) ? Nbt.formatNumber(tag.type, tag.value) : null;

            if (tag.name?.toLowerCase().includes(needle) || value?.toLowerCase().includes(needle)) {
                found.push({ tag, trail });
            }

            if (Nbt.isContainer(tag.type)) {
                const inner = [...trail, tag];

                tag.value.forEach((child) => visit(child, inner));
            }
        };

        visit(document_.root, []);

        return found;
    }

    function clearMatches() {
        matches = [];
        matchedTags = new WeakSet();

        if (ui.query) {
            ui.matchIndex = -1;
            ui.matchCount = null;
        }
    }

    function showMatch(index) {
        const match = matches[index];

        if (!match) {
            return;
        }

        ui.matchIndex = index;
        match.trail.forEach((tag) => expanded.add(tag));
        buildRows();
        select({ tag: match.tag });
    }

    function menuFor(row) {
        const tag = row.tag;
        const canAdd = !row.array && Nbt.isContainer(tag.type);
        const container = row.array ? null : canAdd ? tag : row.parent;
        const items = [];

        if (row.array || Nbt.isArray(tag?.type)) {
            items.push({ label: S.add_entry, run: () => addArrayEntry(row) });
        } else if (container?.type === Nbt.LIST && container.value.length > 0) {
            items.push({ label: translate(S.add_element, { type: typeName(container.elementType) }), run: () => addTag(row, container.elementType) });
        } else if (container) {
            items.push({ label: S.add_tag, types: NEW_TAG_TYPES.map((type) => ({ type, badge: TYPE_LABELS[type], label: typeName(type), run: () => addTag(row, type) })) });
        }

        if (!row.array) {
            if (row.parent?.type === Nbt.COMPOUND) {
                items.push({ label: S.rename, hint: 'F2', run: () => startEdit('name') });
            }

            items.push({ label: S.edit_snbt, run: () => openSnbt(row) });
            items.push({ label: S.copy, hint: 'Ctrl+C', run: () => copy(row) });
            items.push({ label: S.paste, hint: 'Ctrl+V', disabled: clipboard === null, run: () => paste(row, clipboard.snbt) });

            if (row.parent) {
                items.push({ label: S.duplicate, hint: 'Ctrl+D', run: () => duplicate(row) });
                items.push({ label: S.move_up, hint: 'Alt+↑', disabled: row.index === 0, run: () => move(row, -1) });
                items.push({ label: S.move_down, hint: 'Alt+↓', disabled: row.index === row.parent.value.length - 1, run: () => move(row, 1) });
            }
        }

        if (row.array || row.parent) {
            items.push({ label: S.delete, hint: 'Del', danger: true, run: () => remove(row) });
        }

        return items;
    }

    function openMenu(row, x, y) {
        selectRow(row);

        const items = menuFor(row);

        if (items.length) {
            // Stay on the screen, the menu is about 22rem high at most.
            ui.menu = { items, x: Math.min(x, window.innerWidth - 260), y: Math.min(y, window.innerHeight - 360) };
        }
    }

    function openSnbt(row) {
        ui.snbt = { row, text: Nbt.stringify(row.tag, 2), error: '' };
    }

    function moveSelection(delta) {
        const next = Math.max(0, Math.min(rows.length - 1, selectedIndex() + delta));

        if (rows[next]) {
            selectRow(rows[next]);
        }
    }

    function toggle(tag) {
        if (expanded.has(tag)) {
            expanded.delete(tag);
        } else {
            expanded.add(tag);
        }

        refresh();
    }

    function setAllExpanded(open) {
        expanded = new WeakSet();

        if (open) {
            const visit = (tag) => {
                if (Nbt.isContainer(tag.type)) {
                    expanded.add(tag);
                    tag.value.forEach(visit);
                }
            };

            visit(document_.root);
        } else {
            expanded.add(document_.root);
        }

        if (selection && !rowsContainSelection()) {
            selection = { tag: document_.root };
        }

        ui.$refs.viewport.scrollTop = 0;
        refresh();
    }

    function rowsContainSelection() {
        buildRows();

        return selectedIndex() >= 0;
    }

    async function upload(target, bytes) {
        const url = new URL(target.url);
        const body = new FormData();

        url.searchParams.append('directory', target.directory);
        body.append('files', new File([bytes], target.name));

        const response = await fetch(url, { method: 'POST', body });

        if (!response.ok) {
            throw new Error(`Upload failed with status ${response.status}`);
        }
    }

    const leaveWarning = (event) => {
        if (ui.dirty) {
            event.preventDefault();
        }
    };

    const leaveConfirmation = (event) => {
        if (ui.dirty && !window.confirm(S.unsaved)) {
            event.preventDefault();
        }
    };

    return {
        S,
        state: 'loading', // loading, ready, error
        errorMessage: '',
        fileName: config.fileName,
        listUrl: config.listUrl,
        fileSize: 0,
        offline: true,
        canSave: false,
        dirty: false,
        canUndo: false,
        canRedo: false,
        saving: false,
        conflict: false,
        compression: 'gzip',
        query: '',
        matchCount: null,
        matchIndex: -1,
        detail: null,
        menu: null,
        snbt: null,
        numberTypes: [Nbt.BYTE, Nbt.SHORT, Nbt.INT, Nbt.LONG, Nbt.FLOAT, Nbt.DOUBLE].map((type) => ({ type, label: typeName(type) })),

        async init() {
            ui = this;

            window.addEventListener('beforeunload', leaveWarning);
            document.addEventListener('livewire:navigate', leaveConfirmation);

            try {
                const file = await $wire.openFile();

                if (file.error) {
                    this.errorMessage = S.errors[file.error];
                    this.state = 'error';

                    return;
                }

                const response = await fetch(file.url);

                if (!response.ok) {
                    throw new Error(`Download failed with status ${response.status}`);
                }

                document_ = await Nbt.parse(new Uint8Array(await response.arrayBuffer()));
                modified = file.modified;

                this.fileSize = file.size;
                this.offline = file.offline;
                this.canSave = file.canSave;
                this.compression = document_.compression;

                expanded.add(document_.root);
                selection = { tag: document_.root };
                buildRows();

                this.state = 'ready';

                this.$nextTick(() => {
                    observer = new ResizeObserver(render);
                    observer.observe(this.$refs.viewport);
                    refresh();
                });
            } catch (error) {
                this.errorMessage = error instanceof Nbt.NbtError ? translate(S.errors.parse_failed, { reason: errorText(error) }) : S.errors.load_failed;
                this.state = 'error';

                if (!(error instanceof Nbt.NbtError)) {
                    console.error('[nbt-editor]', error);
                }
            }
        },

        destroy() {
            observer?.disconnect();
            window.removeEventListener('beforeunload', leaveWarning);
            document.removeEventListener('livewire:navigate', leaveConfirmation);
        },

        onScroll() {
            if (editing) {
                finishEdit(true);
            }

            render();
        },

        rowOf(target) {
            const node = target.closest('.nbt-row');

            return node ? rows[Number(node.dataset.index)] : null;
        },

        onClick(event) {
            const row = this.rowOf(event.target);

            if (!row) {
                return;
            }

            if (event.target.closest('[data-toggle]')) {
                toggle(row.tag);
            } else if (event.target.closest('[data-menu]')) {
                const box = event.target.getBoundingClientRect();

                openMenu(row, box.left, box.bottom);
            } else {
                selectRow(row);

                // A dblclick event never reaches the row: the first click draws it anew.
                if (event.detail === 2) {
                    this.onDoubleClick(row, event.target);
                }
            }
        },

        onDoubleClick(row, target) {
            if (row.tag && isExpandable(row.tag)) {
                toggle(row.tag);
            } else if (target.closest('.nbt-name')) {
                startEdit('name');
            } else {
                startEdit('value');
            }
        },

        onContextMenu(event) {
            const row = this.rowOf(event.target);

            if (row && this.canSave) {
                event.preventDefault();
                openMenu(row, event.clientX, event.clientY);
            }
        },

        onKeyDown(event) {
            const row = selectedRow();
            const mod = event.ctrlKey || event.metaKey;

            if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && this.canSave && row) {
                move(row, event.key === 'ArrowUp' ? -1 : 1);
            } else if (event.key === 'ArrowUp') {
                moveSelection(-1);
            } else if (event.key === 'ArrowDown') {
                moveSelection(1);
            } else if (event.key === 'PageUp') {
                moveSelection(-20);
            } else if (event.key === 'PageDown') {
                moveSelection(20);
            } else if (event.key === 'ArrowRight' && row?.tag && isExpandable(row.tag)) {
                if (expanded.has(row.tag)) {
                    moveSelection(1);
                } else {
                    toggle(row.tag);
                }
            } else if (event.key === 'ArrowLeft' && row?.tag && expanded.has(row.tag)) {
                toggle(row.tag);
            } else if (event.key === 'ArrowLeft' && row) {
                const parent = row.array ?? row.parent;

                if (parent) {
                    select({ tag: parent });
                }
            } else if (event.key === 'Enter' && row) {
                startEdit('value');
            } else if (event.key === 'F2') {
                startEdit('name');
            } else if (event.key === 'Delete' && this.canSave && row) {
                remove(row);
            } else if (mod && event.key === 'd' && this.canSave && row) {
                duplicate(row);
            } else if (mod && event.key === 'c' && row && !window.getSelection()?.toString()) {
                copy(row);
            } else {
                return;
            }

            event.preventDefault();
        },

        onPaste(event) {
            const row = selectedRow();
            const text = event.clipboardData?.getData('text');

            if (this.canSave && row && text) {
                event.preventDefault();
                paste(row, text);
            }
        },

        onWindowKeyDown(event) {
            if (this.state !== 'ready' || !(event.ctrlKey || event.metaKey)) {
                return;
            }

            const key = event.key.toLowerCase();

            if (key === 's') {
                event.preventDefault();
                document.activeElement?.blur();
                this.save();
            } else if (key === 'f') {
                event.preventDefault();
                this.$refs.search.focus();
            } else if (!isTyping(document.activeElement) && key === 'z') {
                event.preventDefault();

                if (event.shiftKey) {
                    redo();
                } else {
                    undo();
                }
            } else if (!isTyping(document.activeElement) && key === 'y') {
                event.preventDefault();
                redo();
            }
        },

        undo,
        redo,

        expandAll() {
            setAllExpanded(true);
        },

        collapseAll() {
            setAllExpanded(false);
        },

        setCompression(value) {
            const before = document_.compression;

            run(() => { document_.compression = value; this.compression = value; }, () => { document_.compression = before; this.compression = before; });
        },

        search() {
            matches = this.query === '' ? [] : collectMatches(this.query);
            matchedTags = new WeakSet(matches.map((match) => match.tag));

            this.matchCount = this.query === '' ? null : matches.length;
            this.matchIndex = -1;

            render();

            if (matches.length) {
                showMatch(0);
            }
        },

        nextMatch(delta) {
            if (this.matchCount === null) {
                this.search();
            } else if (matches.length) {
                showMatch((this.matchIndex + delta + matches.length) % matches.length);
            }
        },

        matchText() {
            if (this.matchCount === null) {
                return '';
            }

            return this.matchCount === 0 ? S.no_matches : translate(S.match_of, { index: this.matchIndex + 1, count: this.matchCount });
        },

        closeMenu() {
            this.menu = null;
        },

        runMenuItem(item) {
            this.closeMenu();
            item.run();
        },

        panelName() {
            this.applyPanel(() => applyName(selectedRow(), this.detail.name));
        },

        panelValue() {
            this.applyPanel(() => applyValue(selectedRow(), this.detail.value));
        },

        panelType(value) {
            this.applyPanel(() => convert(selectedRow(), Number(value)));
        },

        applyPanel(apply) {
            try {
                apply();
            } catch (error) {
                this.detail.error = errorText(error);
            }
        },

        panelSnbt() {
            const row = selectedRow();

            if (row) {
                openSnbt(row);
            }
        },

        copyPath() {
            navigator.clipboard?.writeText(this.detail.path).catch(() => {});
            notify(S.copied, null, 'success');
        },

        applySnbt() {
            try {
                replace(this.snbt.row, Nbt.parseSnbt(this.snbt.text));
                this.snbt = null;
            } catch (error) {
                this.snbt.error = errorText(error);
            }
        },

        async save(overwrite = false) {
            this.conflict = false;

            if (this.saving || !this.dirty || !this.canSave) {
                return;
            }

            this.saving = true;

            const saved = topCommand();
            let uploaded = false;

            try {
                const bytes = await Nbt.serialize(document_);
                const target = await $wire.prepareSave(overwrite ? null : modified);

                if (target.conflict) {
                    this.conflict = true;

                    return;
                }

                if (target.failed) {
                    notify(S.save_failed, S.errors.node_unreachable, 'danger');

                    return;
                }

                uploaded = true;
                await upload(target, bytes);

                const result = await $wire.finishSave(bytes.length);

                if (!result.ok) {
                    throw new Error('The uploaded file could not be swapped in');
                }

                uploaded = false;
                modified = result.modified;
                savedCommand = saved;

                this.fileSize = bytes.length;
                this.dirty = topCommand() !== savedCommand;

                notify(S.saved, this.fileName, 'success');
            } catch (error) {
                notify(S.save_failed, errorText(error), 'danger');

                if (uploaded) {
                    await $wire.abortSave().catch(() => {});
                }
            } finally {
                this.saving = false;
            }
        },

        formatBytes,
    };
});
