const spectrum = [6, 167, 224, 41, 281, 100, 332, 191, 20, 252, 138, 64, 311, 205, 357, 33, 263, 151, 53, 185];
const variants = [0, 0, 0, 0, 0, 1, 0, 1, -1, 0, -1, 1, -1, 1, -1, 1, 1, 1, -1, -1];
const palettes = {
    pastel: [68, 75, 12], gems: [72, 49, 13], neon: [96, 59, 9],
    watercolor: [61, 63, 12], petals: [83, 55, 10],
};
export function customUsable(v, count) {
    return v.colors.length >= count && (v.markers || v.contrast || new Set(v.colors).size === v.colors.length);
}
export function colorFor(id, visual, count) {
    if (visual.custom && customUsable(visual, count)) return visual.colors[id];
    const [sat, light, variation] = palettes[visual.style];
    return `hsl(${spectrum[id]} ${sat}% ${light + variants[id] * variation}%)`;
}
