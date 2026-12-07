import { button, el } from './dom.js';
import { bottle } from './bottles.js';
import { customUsable } from './palettes.js';
import { backgrounds, completedOrders, hex, scales, shapes, speeds, styles } from '../preferences.js';
import { fontOptions, selectionEffects, themeColors, themes } from '../ui-options.js';
import { mixes } from '../core/game.js';

const ranges = { colors: [2, 20], layers: [3, 8], empty: [1, 6] };
const baseColors = ['#e17062', '#4bb99f', '#4281cf', '#efbe56', '#ad78ce', '#92ad47'];
const previewLayers = [0, 1, 2, 3];
const initialCustom = Array.from({ length: 20 }, (_, i) => baseColors[i] ??
    '#' + ((0x223344 + i * 0x439c3f) % 0x1000000).toString(16).padStart(6, '0'));

function select(label, value, options, action, t) {
    const input = el('select', { 'data-bsort-field': label }, ...options.map(option => el('option', { value: option },
        t(label === 'background' && option === 'light' ? 'daylight' : option))));
    input.value = value;
    input.addEventListener('change', () => action(input.value));
    return el('label', { class: 'bsort-field' }, t(label), input);
}
function range(label, value, min, max, action, t) {
    const input = el('input', { type: 'range', value, min, max });
    const output = el('output', {}, String(value));
    input.addEventListener('input', () => { output.value = input.value; action(Number(input.value)); });
    return el('label', { class: 'bsort-field' }, el('span', {}, t(label), ' ', output), input);
}
function check(label, value, action, t) {
    const input = el('input', { type: 'checkbox' });
    input.checked = value;
    input.addEventListener('change', () => action(input.checked));
    return el('label', { class: 'bsort-toggle' }, input, t(label));
}

function colorField(label, value, action, t) {
    const input = el('input', { type: 'color', value });
    input.addEventListener('input', () => action(input.value));
    return el('label', { class: 'bsort-field' }, t(label), input);
}

function imageField(t, upload, remove) {
    const file = el('input', {
        type: 'file', accept: 'image/png,image/jpeg,image/webp',
        'aria-label': t('upload'), class: 'bsort-file-input',
    });
    file.addEventListener('change', async () => {
        if (file.files[0]) await upload(file.files[0]);
        file.value = '';
    });
    const picker = button(t('chooseImage'), () => file.click(), 'bsort-primary');
    return el('div', {}, file, el('p', { class: 'bsort-secondary' }, t('upload')),
        el('div', { class: 'bsort-actions' }, picker, button(t('deleteImage'), remove)));
}

function themeView(panel, { theme, t, changeOption, resetOption }) {
    const change = changes => changeOption('theme', changes);
    const pickers = new Map();
    const preset = select('themePreset', theme.preset, [...Object.keys(themes), 'inheritTheme', 'customTheme'], value => {
        change({ preset: value, ...themes[value] });
        for (const [key, input] of pickers) input.value = theme[key];
    }, t);
    const presetInput = preset.querySelector('select');
    const colors = themeColors.map(key => {
        const field = colorField(key, theme[key], value => {
            change({ preset: 'customTheme', [key]: value });
            presetInput.value = 'customTheme';
        }, t);
        pickers.set(key, field.querySelector('input'));
        return field;
    });
    panel.append(preset, el('div', { class: 'bsort-fields' }, ...colors),
        el('div', { class: 'bsort-fields' },
            range('borderOpacity', theme.borderOpacity, 0, 100, value => change({ borderOpacity: value }), t),
            range('panelOpacity', theme.panelOpacity, 0, 100, value => change({ panelOpacity: value }), t),
            range('radius', theme.radius, 0, 28, value => change({ radius: value }), t)),
        select('fontLabel', theme.font, Object.keys(fontOptions), value => change({ font: value }), t),
        button(t('resetTheme'), () => resetOption('theme')));
}

function selectionView(panel, { visual, selection, colorCount, t, changeOption, uploadImage, deleteImage, resetOption }) {
    const change = (key, value) => changeOption('selection', { [key]: value });
    const sample = el('div', { class: 'bsort-cell', 'aria-pressed': 'true' },
        bottle([0, 1, 1], 4, visual, colorCount).art);
    panel.append(el('div', { class: 'bsort-preview', 'aria-label': t('preview') }, sample),
        check('disableEffects', !selection.enabled, value => change('enabled', !value), t),
        check('lift', selection.lift, value => change('lift', value), t));
    for (const effect of selectionEffects.slice(1)) {
        const color = effect + 'Color', opacity = effect + 'Opacity';
        panel.append(el('fieldset', {}, el('legend', {}, t(effect)), check('effectEnabled', selection[effect],
            value => change(effect, value), t), el('div', { class: 'bsort-fields' },
            colorField('effectColor', selection[color], value => change(color, value), t),
            range('effectOpacity', selection[opacity], 0, 100, value => change(opacity, value), t))));
    }
    panel.append(el('fieldset', {}, el('legend', {}, t('selectionImage')),
        imageField(t, file => uploadImage(file, 'selection'), () => deleteImage('selection'))),
        button(t('resetSelection'), () => resetOption('selection')));
}

export function settingsView({ settings, t, colorCount, code, tab, chooseTab, changeGeneration, changeVisual,
    startNew, playCode, uploadImage, deleteImage, reset, message, changeOption, resetOption }) {
    const { visual, generation } = settings;
    const nav = el('nav', { class: 'bsort-tabs', 'aria-label': t('settings') });
    for (const key of ['game', 'look', 'selection', 'theme', 'motion']) {
        const control = button(t(key), () => chooseTab(key));
        control.setAttribute('aria-pressed', String(tab === key));
        control.id = 'bsort-tab-' + key;
        nav.append(control);
    }
    const panel = el('div', { class: 'bsort-config' }, nav);
    if (tab === 'game') {
        const numeric = el('div', { class: 'bsort-fields' });
        const inputs = {};
        for (const name of ['colors', 'filled', 'layers', 'empty', 'total']) {
            const [min, max] = name === 'colors' ? [2, Math.min(20, generation.filled)]
                : name === 'filled' ? [generation.colors, 40]
                : ranges[name] ?? [generation.filled + 1, generation.filled + 6];
            const input = el('input', { type: 'number', min, max, step: 1,
                value: name === 'total' ? generation.filled + generation.empty : generation[name], inputmode: 'numeric' });
            inputs[name] = input;
            input.addEventListener('change', () => {
                const previous = name === 'total' ? generation.filled + generation.empty : generation[name];
                const n = input.value === '' ? previous : Number(input.value);
                const normalized = Math.min(Number(input.max), Math.max(Number(input.min), Math.round(n)));
                if (input.value === '' || n !== normalized) message('bounded');
                else message('');
                changeGeneration(name, normalized);
                inputs.colors.max = Math.min(20, generation.filled);
                inputs.filled.min = generation.colors;
                inputs.total.min = generation.filled + 1;
                inputs.total.max = generation.filled + 6;
                for (const key of Object.keys(inputs)) inputs[key].value =
                    key === 'total' ? generation.filled + generation.empty : generation[key];
            });
            numeric.append(el('label', { class: 'bsort-field' }, t(name), input));
        }
        const level = el('input', { type: 'text', value: code, maxlength: 40, spellcheck: 'false',
            autocapitalize: 'off', autocomplete: 'off', class: 'bsort-level-code' });
        const copy = button(t('copy'), async () => {
            try {
                await navigator.clipboard.writeText(code);
                message('copied');
            } catch {
                level.value = code;
                level.select();
                message('copyError');
            }
        });
        if (!code) copy.disabled = true;
        panel.append(el('p', { class: 'bsort-secondary' }, t('nextSettings')), numeric,
            select('mix', generation.mix, mixes, value => changeGeneration('mix', value), t),
            button(t('new'), startNew, 'bsort-primary'), el('hr'),
            el('label', { class: 'bsort-field' }, t('code'), level),
            el('div', { class: 'bsort-actions' }, copy, button(t('load'), () => playCode(level.value))));
        return panel;
    }
    if (tab === 'theme') {
        themeView(panel, { theme: settings.theme, t, changeOption, resetOption });
        return panel;
    }
    if (tab === 'selection') {
        selectionView(panel, { visual, selection: settings.selection, colorCount, t, changeOption,
            uploadImage, deleteImage, resetOption });
        return panel;
    }
    const set = (key, redraw = false) => value => changeVisual(key, value, redraw);
    if (tab === 'motion') {
        panel.append(select('speed', visual.speed, speeds, set('speed'), t),
            select('language', visual.language, ['auto', 'ru', 'en'], set('language', true), t),
            button(t('reset'), reset));
        return panel;
    }

    const preview = el('div', { class: 'bsort-preview', 'aria-label': t('preview') });
    const showPreview = next => {
        const sample = { ...next, custom: next.custom && customUsable(next, colorCount) };
        const items = previewLayers.filter(id => id < colorCount);
        preview.replaceChildren(bottle(items, 5, sample, colorCount).art,
            bottle(items.slice(1, 3).reverse(), 5, sample, colorCount).art);
    };
    showPreview(visual);
    function apply(key, value, redraw = false) {
        changeVisual(key, value, redraw);
        showPreview(visual);
    }
    function cards(label, name, options) {
        const container = el('div', { class: 'bsort-cards' });
        const controls = [];
        for (const option of options) {
            const miniature = bottle(previewLayers, 5, { ...visual, [name]: option, markers: false, contrast: false, custom: false }, 4).art;
            const tile = button(miniature, () => {
                apply(name, option);
                controls.forEach(control => control.setAttribute('aria-pressed', String(control === tile)));
            });
            tile.append(el('span', {}, t(option)));
            tile.setAttribute('aria-pressed', String(visual[name] === option));
            controls.push(tile);
            container.append(tile);
        }
        return el('fieldset', {}, el('legend', {}, t(label)), container);
    }
    const fields = el('div', { class: 'bsort-fields' },
        select('background', visual.background, backgrounds, value => apply('background', value), t),
        select('fit', visual.fit, ['cover', 'contain'], value => apply('fit', value), t),
        select('scale', visual.scale, scales, value => apply('scale', value), t));
    const solid = el('input', { type: 'color', value: visual.solid });
    solid.addEventListener('input', () => {
        changeVisual('background', 'solid');
        fields.querySelector('select').value = 'solid';
        apply('solid', solid.value);
    });
    fields.append(el('label', { class: 'bsort-field' }, t('solid'), solid));
    const palette = el('div', { class: 'bsort-palette' });
    function updatePalette() {
        const entries = visual.colors.map((color, i) => {
            const picker = el('input', { type: 'color', value: color, 'aria-label': `${t('colors')} ${i + 1}` });
            const text = el('input', { type: 'text', maxlength: 7, value: color, spellcheck: 'false',
                'aria-label': `HEX ${i + 1}` });
            function update(value) {
                const normalized = value.trim().toLowerCase();
                if (!hex(normalized)) {
                    text.value = visual.colors[i];
                    message('paletteError');
                    return;
                }
                const updated = visual.colors.slice();
                updated[i] = normalized;
                text.value = normalized;
                picker.value = normalized;
                apply('colors', updated);
            }
            picker.addEventListener('input', () => update(picker.value));
            text.addEventListener('change', () => update(text.value));
            return el('label', { class: 'bsort-swatch' }, String(i + 1), picker, text);
        });
        const add = button(t('addColor'), () => {
            apply('colors', visual.colors.concat(initialCustom[visual.colors.length]));
            updatePalette();
            palette.querySelector('.bsort-actions button').focus();
        });
        const remove = button(t('removeColor'), () => {
            apply('colors', visual.colors.slice(0, -1));
            updatePalette();
            palette.querySelector('.bsort-actions button').focus();
        });
        add.disabled = visual.colors.length >= 20;
        remove.disabled = visual.colors.length === 0;
        palette.replaceChildren(el('div', { class: 'bsort-swatches' }, ...entries),
            el('div', { class: 'bsort-actions' }, add, remove));
    }
    updatePalette();
    panel.append(preview, cards('style', 'style', styles), cards('format', 'shape', shapes),
        el('fieldset', {}, el('legend', {}, t('background')), fields,
            imageField(t, file => uploadImage(file), () => deleteImage()),
            range('shade', visual.shade, -70, 70, value => apply('shade', value), t)),
        el('div', { class: 'bsort-fields' },
            select('completedOrder', visual.completedOrder, completedOrders, value => apply('completedOrder', value), t),
            range('glass', visual.glass, 0, 100, value => apply('glass', value), t),
            range('shine', visual.shine, 0, 100, value => apply('shine', value), t)),
        check('markers', visual.markers, value => apply('markers', value), t),
        check('contrast', visual.contrast, value => apply('contrast', value), t),
        check('custom', visual.custom, value => apply('custom', value), t), palette);
    return panel;
}
