import { fontOptions, selectionDefaults, selectionEffects, themeColors, themeDefaults, themes } from './ui-options.js';
import { defaults, filledCount, integer, validParams } from './core/game.js';

export const styles = ['pastel', 'gems', 'neon', 'watercolor', 'petals'];
export const shapes = ['square', 'tall', 'flask'];
export const backgrounds = ['dark', 'light', 'gradient', 'wood', 'stone', 'paper', 'solid', 'image'];
export const speeds = ['auto', 'off', 'fast', 'normal', 'slow'];
export const completedOrders = ['keep', 'top', 'bottom'];
export const scales = ['auto', 'compact', 'large'];
export const hex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
export const appearance = Object.freeze({
    style: 'gems', shape: 'square', background: 'dark', solid: '#253840', fit: 'cover',
    shade: 0, imageId: '', scale: 'auto', completedOrder: 'keep', markers: false, contrast: false, speed: 'auto',
    custom: false, colors: [], glass: 65, shine: 55, language: 'auto',
});
const choices = (value, list, fallback) => list.includes(value) ? value : fallback;
export const imageId = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value) ? value : '';
const percent = (value, fallback) => integer(value, 0, 100) ? value : fallback;
const flag = (value, fallback) => typeof value === 'boolean' ? value : fallback;

export function sanitize(raw, legacy = false) {
    const v = raw?.visual ?? {};
    const colors = Array.isArray(v.colors) && v.colors.length <= 20 && v.colors.every(hex)
        ? v.colors.map(c => c.toLowerCase()) : [];
    const theme = { ...themeDefaults };
    const themeSource = raw?.theme ?? {};
    theme.preset = choices(themeSource.preset, [...Object.keys(themes), 'inheritTheme', 'customTheme'], theme.preset);
    theme.font = choices(themeSource.font, Object.keys(fontOptions), theme.font);
    theme.radius = integer(themeSource.radius, 0, 28) ? themeSource.radius : theme.radius;
    for (const key of themeColors) if (hex(themeSource[key])) theme[key] = themeSource[key];
    for (const key of ['borderOpacity', 'panelOpacity']) theme[key] = percent(themeSource[key], theme[key]);
    const selection = { ...selectionDefaults };
    const selectionSource = raw?.selection ?? {};
    for (const key of ['enabled', ...selectionEffects]) selection[key] = flag(selectionSource[key], selection[key]);
    for (const key of selectionEffects.slice(1)) {
        const color = key + 'Color', opacity = key + 'Opacity';
        if (hex(selectionSource[color])) selection[color] = selectionSource[color];
        selection[opacity] = percent(selectionSource[opacity], selection[opacity]);
    }
    selection.selectionImageId = imageId(selectionSource.selectionImageId);
    return {
        theme, selection,
        generation: validParams(raw?.generation) ? {
            colors: raw.generation.colors, filled: filledCount(raw.generation), layers: raw.generation.layers, empty: raw.generation.empty, mix: raw.generation.mix,
        } : { ...defaults },
        visual: {
            style: choices(v.style, styles, appearance.style), shape: choices(v.shape, shapes, appearance.shape),
            background: choices(v.background, backgrounds, appearance.background),
            fit: choices(v.fit, ['cover', 'contain'], appearance.fit), solid: hex(v.solid) ? v.solid : appearance.solid,
            imageId: imageId(v.imageId),
            shade: integer(v.shade, -70, 70) ? v.shade : appearance.shade,
            scale: choices(v.scale, scales, appearance.scale),
            completedOrder: choices(v.completedOrder, completedOrders, appearance.completedOrder),
            glass: integer(v.glass, 0, 100) ? v.glass : appearance.glass,
            shine: integer(v.shine, 0, 100) ? v.shine : appearance.shine,
            markers: flag(legacy ? v.markers ?? v.labels : v.markers, appearance.markers),
            contrast: flag(v.contrast, appearance.contrast), speed: choices(v.speed, speeds, appearance.speed),
            custom: flag(v.custom, appearance.custom), colors, language: choices(v.language, ['auto', 'ru', 'en'], 'auto'),
        },
    };
}
