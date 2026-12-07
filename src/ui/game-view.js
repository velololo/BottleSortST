import { complete, same, won } from '../core/game.js';
import { codeOf, generatorVersion, parseCode } from '../core/generator.js';
import { start, commit, undo, restart } from '../core/history.js';
import { newSeed } from '../core/random.js';
import { appearance } from '../preferences.js';
import { getImage, localStore, profileStorage, putImage, resizeImage } from '../storage.js';
import { animatePour, duration } from './animation.js';
import { bottle } from './bottles.js';
import { button, el } from './dom.js';
import { translate } from './i18n.js';
import { customUsable } from './palettes.js';
import { paintOptions, selectionDefaults, themeDefaults } from '../ui-options.js';
import { settingsView } from './settings-view.js';

export function createGameView({ handle, locale = () => navigator.language, restoreFocus = trigger => trigger?.focus() } = {}) {
    const lifetime = new AbortController();
    const { keys, imageKey } = profileStorage(handle);
    const store = localStore(() => localStorage, keys);
    let game, settings, notice = '', status = '', selected = -1;
    let page = 'board', tab = 'game', trigger, worker, workerClient, workerTimer, animation, confirmAction;
    const assets = {
        visual: { key: 'imageId', css: 'image', request: 0 },
        selection: { key: 'selectionImageId', css: 'selection-image', request: 0 },
    };
    let imageNotice, imageNoticeTimer;
    let imageBusy = false, isolated = false, conflict = false, renderVersion = 0;
    let cells = [], lastBoard, lastRenderVersion = -1, lastLanguage;
    const t = key => translate(settings?.visual.language === 'auto' ? locale() : settings?.visual.language, key);
    const host = el('div', { id: 'bsort-root' });
    const dialog = el('dialog', { class: 'bsort-window', 'aria-labelledby': 'bsort-title' });
    const title = el('h2', { id: 'bsort-title' });
    const moves = el('span', { class: 'bsort-moves' });
    const gear = button('', toggleSettings, 'bsort-settings');
    const exit = button('×', close, 'bsort-close');
    const main = el('main', { class: 'bsort-scroll' });
    const boardView = el('div', { class: 'bsort-playfield' });
    const board = el('div', { class: 'bsort-grid' });
    const announcement = el('div', { class: 'bsort-status', role: 'status' });
    const warning = el('div', { class: 'bsort-warning', role: 'status', hidden: '' });
    const imageMessage = el('span', { role: 'status' });
    const dismissImageNotice = button('×', () => clearImageNotice());
    const imageBanner = el('div', { class: 'bsort-image-notice', hidden: '' }, imageMessage, dismissImageNotice);
    const footer = el('footer', { class: 'bsort-footer' });
    const undoButton = button('', () => { if (canEdit() && undo(game)) afterEdit(); });
    const restartButton = button('', () => {
        if (canEdit()) ask('confirmRestart', () => { restart(game); afterEdit(); });
    });
    const newButton = button('', () => requestLevel(), 'bsort-primary');
    const effects = el('div', { class: 'bsort-effects', 'aria-hidden': 'true' });
    const question = el('dialog', { class: 'bsort-question', 'aria-labelledby': 'bsort-question-text' });
    const questionText = el('p', { id: 'bsort-question-text' });
    const no = button('', () => dismissQuestion());
    no.autofocus = true;
    const yes = button('', () => {
        const action = confirmAction;
        dismissQuestion();
        action?.();
    }, 'bsort-primary');
    question.append(questionText, el('div', { class: 'bsort-actions' }, no, yes));
    boardView.append(board);
    footer.append(undoButton, restartButton, newButton);
    dialog.append(el('header', {}, title, moves, gear, exit), warning, main, announcement, footer, effects, imageBanner);
    host.append(dialog, question);
    document.body.append(host);

    const events = { signal: lifetime.signal };
    function escape() {
        if (question.open) dismissQuestion();
        else if (page === 'settings') toggleSettings();
        else close();
    }
    for (const modal of [dialog, question]) {
        modal.addEventListener('cancel', event => { event.preventDefault(); escape(); }, events);
        modal.addEventListener('click', event => event.stopPropagation(), events);
        modal.addEventListener('keydown', event => {
            // Prevent the browser's close watcher from acting on two nested modals.
            if (event.key === 'Escape') {
                event.preventDefault();
                if (!event.repeat) escape();
            }
            event.stopPropagation();
        }, events);
    }
    const cancelEffect = () => animation?.();
    window.addEventListener('resize', cancelEffect, events);
    window.visualViewport?.addEventListener('resize', cancelEffect, events);
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => {
        if (!dialog.open || settings.visual.speed !== 'auto') return;
        cancelEffect();
        paintVisual();
    }, events);
    main.addEventListener('scroll', cancelEffect, { ...events, passive: true });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) cancelEffect();
    }, events);
    window.addEventListener('storage', event => {
        try {
            if (settings && event.storageArea === localStorage && store.changed(event.key)) markConflict();
        } catch {
            setNotice('unsaved');
        }
    }, events);

    function read() {
        clearImages(true);
        clearImageNotice();
        const savedGame = store.read('game'), savedSettings = store.read('settings');
        game = savedGame.value;
        settings = savedSettings.value;
        notice = savedGame.error ?? savedSettings.error ?? '';
        renderVersion++;
    }
    function setNotice(key) {
        notice = key;
        if (dialog.open) paintNotice();
    }
    function save(kind) {
        if (conflict || isolated) return false;
        const result = store.write(kind, kind === 'game' ? game : settings);
        if (result === 'conflict') markConflict();
        else if (result) setNotice(result);
        else if (kind === 'game' && notice === 'corrupt') setNotice('');
        return !result;
    }
    function markConflict() {
        conflict = true;
        paintNotice();
    }
    function reload() {
        cancelWorker();
        cancelEffect();
        store.resume();
        isolated = false;
        conflict = false;
        read();
        selected = -1;
        status = '';
        showBoard();
        refreshImages();
    }
    function paintNotice() {
        const content = conflict ? 'conflict' : isolated ? 'isolated' : notice;
        warning.hidden = !content;
        warning.replaceChildren();
        if (!content) return;
        warning.append(el('span', {}, t(content)));
        if (conflict) warning.append(el('div', { class: 'bsort-actions' },
            button(t('reload'), reload),
            button(t('isolate'), () => {
                isolated = true;
                conflict = false;
                store.isolate();
                paintNotice();
                exit.focus();
            })));
    }
    function paintImageNotice() {
        imageBanner.hidden = !imageNotice;
        const message = imageNotice ? t(imageNotice.key) : '';
        if (imageMessage.textContent !== message) imageMessage.textContent = message;
        dismissImageNotice.setAttribute('aria-label', t('dismissImageNotice'));
    }
    function clearImageNotice(kind) {
        if (!imageNotice || (kind && imageNotice.kind !== kind)) return;
        clearTimeout(imageNoticeTimer);
        imageNotice = undefined;
        if (document.activeElement === dismissImageNotice) exit.focus({ preventScroll: true });
        paintImageNotice();
    }
    function showImageNotice(kind, key) {
        clearTimeout(imageNoticeTimer);
        imageNotice = { kind, key };
        paintImageNotice();
        imageNoticeTimer = setTimeout(clearImageNotice, 6000);
    }
    function setStatus(key) {
        status = key;
        const text = key ? t(key) : '';
        if (announcement.textContent !== text) announcement.textContent = text;
    }
    function paintChrome() {
        title.textContent = t('title');
        gear.textContent = t(page === 'board' ? 'settings' : 'back');
        exit.title = t('close');
        exit.setAttribute('aria-label', t('close'));
        undoButton.textContent = t('undo');
        restartButton.textContent = t('restart');
        newButton.textContent = t('new');
        moves.textContent = `${t('moves')} ${game?.history.length ?? 0}`;
        footer.hidden = page !== 'board';
        undoButton.disabled = restartButton.disabled = !game?.history.length || Boolean(worker || animation);
        newButton.disabled = Boolean(worker || animation);
        gear.disabled = Boolean(worker);
        paintNotice();
        paintImageNotice();
    }
    function paintVisual() {
        const v = settings.visual;
        dialog.dataset.bsortBackground = v.background;
        dialog.dataset.bsortScale = v.scale;
        dialog.dataset.bsortStill = String(!duration(v.speed));
        dialog.style.setProperty('--bsort-solid', v.solid);
        dialog.style.setProperty('--bsort-fit', v.fit);
        dialog.style.setProperty('--bsort-shade', v.shade >= 0 ? '#fff' : '#091317');
        dialog.style.setProperty('--bsort-shade-opacity', String(Math.abs(v.shade) / 100));
        paintOptions(host, settings);
        for (const [kind, asset] of Object.entries(assets)) {
            const active = kind === 'visual' ? v.background === 'image' : settings.selection.enabled;
            dialog.style.setProperty('--bsort-' + asset.css, asset.url && active ? `url("${asset.url}")` : 'none');
        }
    }
    function updateBoard() {
        paintChrome();
        if (!game) {
            board.replaceChildren();
            cells = [];
            lastBoard = null;
            setStatus(worker ? 'loading' : status);
            return;
        }
        const { board: layout, params } = game;
        const language = t('bottle');
        if (cells.length !== layout.length) {
            cells = layout.map((_, i) => {
                const cell = button('', () => clickBottle(i), 'bsort-cell');
                cell.dataset.bsortIndex = String(i);
                return cell;
            });
            board.replaceChildren(...cells);
            lastBoard = null;
        }
        const order = settings.visual.completedOrder;
        const finished = [], remaining = [];
        for (const [i, stack] of layout.entries()) {
            const cell = cells[i], done = complete(stack, params.layers);
            if (order !== 'keep') (done ? finished : remaining).push(cell);
            if (lastBoard?.[i] !== stack || renderVersion !== lastRenderVersion || language !== lastLanguage) {
                const name = `${t('bottle')} ${i + 1}, ${stack.length ? `${t('bottomTop')}: ${stack.map(color => color + 1).join(', ')}` : t('empty')}${done ? `, ${t('finished')}` : ''}`;
                cell.setAttribute('aria-label', name);
                cell.replaceChildren(bottle(stack, params.layers, settings.visual, params.colors, { complete: done }).art);
                if (done && lastBoard && !complete(lastBoard[i], params.layers)) {
                    cell.classList.remove('bsort-polished');
                    // A fresh SVG restarts the one-shot highlight without scheduling a timer.
                    cell.classList.add('bsort-polished');
                } else cell.classList.remove('bsort-polished');
            }
            cell.setAttribute('aria-pressed', String(i === selected));
            cell.setAttribute('aria-disabled', String(Boolean(animation || worker)));
        }
        const visibleCells = order === 'top' ? finished.concat(remaining)
            : order === 'bottom' ? remaining.concat(finished) : cells;
        // Reorder only the DOM. Click handlers, game history and the animation
        // continue to address the bottles by their original position in cells.
        const focused = board.contains(document.activeElement) ? document.activeElement : null;
        visibleCells.forEach((cell, index) => {
            if (board.children[index] !== cell) board.insertBefore(cell, board.children[index] ?? null);
        });
        if (focused && document.activeElement !== focused) focused.focus({ preventScroll: true });
        lastBoard = layout;
        lastRenderVersion = renderVersion;
        lastLanguage = language;
        board.classList.toggle('bsort-won', won(layout, params.layers));
        if (worker) return setStatus('loading');
        if (won(layout, params.layers)) return setStatus('victory');
        if (status === 'invalid' || status === 'generatorError' || status === 'busy') return setStatus(status);
        const possible = layout.some((stack, i) => stack.length &&
            layout.some((target, j) => i !== j && target.length < params.layers &&
                (!target.length || target.at(-1) === stack.at(-1))));
        setStatus(!possible ? 'dead' : selected === -1 ? 'pick' : 'target');
    }
    function afterEdit() {
        selected = -1;
        status = '';
        save('game');
        updateBoard();
    }
    function canEdit() {
        return game && !worker && !animation && !confirmAction;
    }
    function clickBottle(index) {
        if (!canEdit()) return;
        const layout = game.board;
        if (selected === index || selected === -1) {
            selected = selected === index || !layout[index].length ? -1 : index;
            status = '';
            updateBoard();
            return;
        }
        const from = selected;
        const move = commit(game, from, index);
        if (!move) {
            if (layout[index].length) selected = index;
            setStatus('invalid');
            updateBoard();
            return;
        }
        selected = -1;
        status = '';
        save('game');
        const visual = settings.visual;
        const ms = duration(visual.speed);
        if (!ms || document.hidden) { updateBoard(); return; }
        try {
            animation = animatePour({ layer: effects, source: cells[from], target: cells[index],
                from: layout[from], to: layout[index], move, capacity: game.params.layers, visual,
                colors: game.params.colors, ms, done() { animation = null; updateBoard(); } });
            paintChrome();
            for (const cell of cells) {
                cell.setAttribute('aria-pressed', 'false');
                cell.setAttribute('aria-disabled', 'true');
            }
        } catch {
            animation = null;
            lastBoard = null;
            effects.replaceChildren();
            updateBoard();
        }
    }
    function dismissQuestion() {
        confirmAction = null;
        if (question.open) question.close();
    }
    function ask(key, action) {
        if (confirmAction) return;
        confirmAction = action;
        questionText.textContent = t(key);
        no.textContent = t('cancel');
        yes.textContent = t('confirm');
        question.showModal();
        no.focus();
    }
    function cancelWorker() {
        clearTimeout(workerTimer);
        if (worker) {
            worker.terminate();
            workerClient = null;
        }
        worker = null;
    }
    function requestLevel(imported = null) {
        if (worker || animation || confirmAction) return;
        const params = imported?.params ?? { ...settings.generation };
        function generate() {
            const seed = imported?.seed ?? newSeed();
            runWorker(params, seed, !imported, imported?.version ?? generatorVersion);
        }
        if (game?.history.length && !won(game.board, game.params.layers)) ask('confirmNew', generate);
        else generate();
    }
    function runWorker(params, seed, retry, version) {
        status = 'loading';
        const fail = () => {
            cancelWorker();
            setStatus('generatorError');
            paintChrome();
            if (page === 'board') updateBoard();
        };
        try {
            workerClient ??= new Worker(new URL('../core/worker.js', import.meta.url), { type: 'module' });
            worker = workerClient;
            workerTimer = setTimeout(fail, 15000);
            worker.onerror = fail;
            worker.onmessage = ({ data }) => {
                if (!data.level) return fail();
                clearTimeout(workerTimer);
                worker.onmessage = null;
                worker.onerror = null;
                worker = null;
                if (retry && game && same(data.level.initial, game.initial)) {
                    runWorker(params, (seed + 1) >>> 0, false, version);
                    return;
                }
                game = start(data.level);
                save('game');
                selected = -1;
                status = '';
                showBoard();
                if (dialog.open) exit.focus();
            };
            worker.postMessage({ params, seed, version });
            setStatus('loading');
            paintChrome();
            if (page === 'board') updateBoard();
        } catch {
            fail();
        }
    }
    function currentCode() {
        return game ? codeOf(game.params, game.seed, game.generatorVersion) : '';
    }
    function showBoard() {
        page = 'board';
        if (main.firstChild !== boardView) main.replaceChildren(boardView);
        paintVisual();
        updateBoard();
    }
    function showSettings(focus = '') {
        page = 'settings';
        const scroll = main.scrollTop;
        main.replaceChildren(settingsView({
            settings, t, colorCount: game?.params.colors ?? settings.generation.colors, code: currentCode(), tab, chooseTab(next) {
                tab = next;
                status = '';
                showSettings('bsort-tab-' + tab);
                main.scrollTop = 0;
            },
            changeGeneration(key, value) {
                const params = settings.generation;
                if (key === 'total') params.empty = value - params.filled;
                else params[key] = value;
                save('settings');
            },
            changeVisual(key, value, redraw) {
                cancelEffect();
                settings.visual[key] = value;
                renderVersion++;
                paintVisual();
                save('settings');
                if (key === 'background') {
                    if (value !== 'image') {
                        assets.visual.request++;
                        clearImageNotice('visual');
                    } else if (!assets.visual.url) {
                        void refreshImage('visual');
                    }
                }
                paletteStatus();
                if (redraw) {
                    showSettings();
                    main.querySelector('select')?.focus();
                }
            },
            startNew: () => requestLevel(),
            playCode(value) {
                const parsed = parseCode(value);
                if (!parsed) setStatus('invalidCode');
                else requestLevel(parsed);
            },
            changeOption(group, changes) {
                cancelEffect();
                Object.assign(settings[group], changes);
                paintVisual();
                save('settings');
            },
            resetOption(group) {
                if (group === 'selection') {
                    const id = settings.selection.selectionImageId;
                    resetImage('selection');
                    clearImageNotice('selection');
                    settings.selection = { ...selectionDefaults };
                    if (save('settings') && id) void removeImage(id);
                } else {
                    settings.theme = { ...themeDefaults };
                    save('settings');
                }
                showSettings('bsort-tab-' + tab);
            },
            uploadImage: (file, group) => changeImage(file, group),
            deleteImage: group => changeImage(null, group),
            reset() {
                const { imageId, background } = settings.visual;
                resetImage('visual');
                clearImageNotice('visual');
                settings.visual = { ...appearance, language: settings.visual.language, colors: [] };
                renderVersion++;
                paintVisual();
                if (save('settings') && (imageId || background === 'image')) void removeImage(imageId);
                status = '';
                showSettings();
                main.querySelector('select')?.focus();
            },
            message: setStatus,
        }));
        main.scrollTop = scroll;
        paintChrome();
        paintVisual();
        if (focus) document.getElementById(focus)?.focus();
        if (tab === 'look') paletteStatus();
        else setStatus(status);
    }
    function paletteStatus() {
        const count = game?.params.colors ?? settings.generation.colors;
        const { visual } = settings;
        if (visual.custom && !customUsable(visual, count)) setStatus('paletteFallback');
        else setStatus(count >= 14 && !visual.markers && !visual.contrast ? 'manyColors' : '');
    }
    function toggleSettings() {
        if (worker) return;
        cancelEffect();
        status = '';
        if (page === 'board') {
            showSettings();
            main.scrollTop = 0;
        } else {
            showBoard();
        }
        gear.focus();
    }
    function setImage(asset, blob) {
        if (asset.url) URL.revokeObjectURL(asset.url);
        asset.url = blob ? URL.createObjectURL(blob) : null;
    }
    function resetImage(kind, clearMemory = true) {
        const asset = assets[kind];
        asset.request++;
        if (clearMemory) asset.memory = undefined;
        setImage(asset, null);
    }
    function clearImages(clearMemory) {
        for (const kind of Object.keys(assets)) resetImage(kind, clearMemory);
    }
    async function refreshImage(kind) {
        const asset = assets[kind];
        const id = settings[kind][asset.key];
        if (kind === 'visual' ? settings.visual.background !== 'image' : !id && !asset.memory) return;
        const request = ++asset.request;
        let blob;
        try {
            blob = asset.memory !== undefined ? asset.memory : await getImage(imageKey(id));
        } catch {
            if (request === asset.request && dialog.open) showImageNotice(kind, 'imageUnavailable');
            return;
        }
        if (request !== asset.request || !dialog.open) return;
        setImage(asset, blob);
        if (!blob) {
            settings[kind][asset.key] = '';
            if (kind === 'visual') {
                settings.visual.background = appearance.background;
                const picker = main.querySelector('[data-bsort-field="background"]');
                if (picker) picker.value = settings.visual.background;
            }
            save('settings');
            showImageNotice(kind, 'imageError');
        } else {
            clearImageNotice(kind);
        }
        paintVisual();
    }
    function refreshImages() {
        for (const kind of Object.keys(assets)) void refreshImage(kind);
    }
    async function changeImage(file, kind = 'visual') {
        if (imageBusy || worker) return setStatus('busy');
        if (conflict) return;
        imageBusy = true;
        const asset = assets[kind];
        const request = ++asset.request;
        let newId = '';
        try {
            const blob = file ? await resizeImage(file) : null;
            if (request !== asset.request || !dialog.open) return;
            const oldId = settings[kind][asset.key];
            const hadImage = Boolean(oldId || kind === 'visual');
            if (blob && !isolated && !conflict) {
                try {
                    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
                    newId = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
                    await putImage(blob, imageKey(newId));
                } catch {
                    newId = '';
                    setNotice('unsaved');
                }
            }
            if (request !== asset.request || !dialog.open) {
                if (newId) void removeImage(newId);
                return;
            }
            if (kind === 'visual') {
                if (blob) settings.visual.background = 'image';
                else if (settings.visual.background === 'image') settings.visual.background = appearance.background;
            }
            settings[kind][asset.key] = newId;
            const saved = (!blob || Boolean(newId)) && save('settings');
            if (!saved && newId) {
                settings[kind][asset.key] = '';
                void removeImage(newId);
            }
            asset.memory = saved ? undefined : blob;
            if (saved && hadImage && (oldId !== newId || !blob)) void removeImage(oldId);
            setImage(asset, blob);
            clearImageNotice(kind);
            if (page === 'settings') showSettings();
            else showBoard();
        } catch {
            if (request === asset.request && dialog.open) showImageNotice(kind, 'fileError');
        } finally {
            imageBusy = false;
        }
    }
    async function removeImage(id) {
        try {
            await putImage(null, imageKey(id));
        } catch {
            setNotice('unsaved');
        }
    }
    function open(from) {
        if (dialog.open || lifetime.signal.aborted) return;
        trigger = from;
        if (!settings) read();
        status = '';
        showBoard();
        dialog.showModal();
        exit.focus();
        refreshImages();
        if (!game && !conflict && notice !== 'corrupt') requestLevel();
    }
    function close() {
        dismissQuestion();
        cancelWorker();
        cancelEffect();
        selected = -1;
        clearImages(false);
        clearImageNotice();
        if (settings) paintVisual();
        if (dialog.open) {
            dialog.close();
            restoreFocus(trigger);
        }
    }
    function dispose() {
        close();
        workerClient?.terminate();
        workerClient = null;
        lifetime.abort();
        host.remove();
    }
    return { open, dispose };
}
