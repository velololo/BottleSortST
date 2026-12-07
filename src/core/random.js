export function random(seed) {
    let state = seed;
    return max => {
        state = (state + 0x6D2B79F5) >>> 0;
        let x = Math.imul(state ^ (state >>> 15), state | 1);
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
        return Math.floor(((x ^ (x >>> 14)) >>> 0) / 4294967296 * max);
    };
}
export function shuffle(items, next) {
    for (let i = items.length - 1; i > 0; i--) {
        const j = next(i + 1);
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}
export function newSeed() {
    return globalThis.crypto?.getRandomValues(new Uint32Array(1))[0] ?? Math.floor(Math.random() * 4294967296);
}
