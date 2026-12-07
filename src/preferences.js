import { defaults, integer, validParams } from './core/game.js';

export const styles = ['pastel', 'gems', 'neon', 'watercolor', 'petals'];
export const shapes = ['square', 'tall', 'flask'];
export const backgrounds = ['dark', 'light', 'gradient', 'wood', 'stone', 'paper', 'solid', 'image'];
export const speeds = ['auto', 'off', 'fast', 'normal', 'slow'];
export const scales = ['auto', 'compact', 'large'];
export const hex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
export const appearance = Object.freeze({
    style: 'gems', shape: 'square', background: 'dark', solid: '#253840', fit: 'cover',
    shade: 0, imageId: '', scale: 'auto', markers: false, contrast: false, speed: 'auto',
    custom: false, colors: [], glass: 65, shine: 55, language: 'auto',
});
const choices = (value, list, fallback) => list.includes(value) ? value : fallback;
const flag = (value, fallback) => typeof value === 'boolean' ? value : fallback;

export function sanitize(raw, legacy = false) {
    const v = raw?.visual ?? {};
    const colors = Array.isArray(v.colors) && v.colors.length <= 20 && v.colors.every(hex)
        ? v.colors.map(c => c.toLowerCase()) : [];
    return {
        generation: validParams(raw?.generation) ? {
            colors: raw.generation.colors, layers: raw.generation.layers, empty: raw.generation.empty, mix: raw.generation.mix,
        } : { ...defaults },
        visual: {
            style: choices(v.style, styles, appearance.style), shape: choices(v.shape, shapes, appearance.shape),
            background: choices(v.background, backgrounds, appearance.background),
            fit: choices(v.fit, ['cover', 'contain'], appearance.fit), solid: hex(v.solid) ? v.solid : appearance.solid,
            imageId: typeof v.imageId === 'string' && /^[a-f0-9]{32}$/.test(v.imageId) ? v.imageId : '',
            shade: integer(v.shade, -70, 70) ? v.shade : appearance.shade,
            scale: choices(v.scale, scales, appearance.scale),
            glass: integer(v.glass, 0, 100) ? v.glass : appearance.glass,
            shine: integer(v.shine, 0, 100) ? v.shine : appearance.shine,
            markers: flag(legacy ? v.markers ?? v.labels : v.markers, appearance.markers),
            contrast: flag(v.contrast, appearance.contrast), speed: choices(v.speed, speeds, appearance.speed),
            custom: flag(v.custom, appearance.custom), colors, language: choices(v.language, ['auto', 'ru', 'en'], 'auto'),
        },
    };
}
