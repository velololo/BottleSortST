export const defaults = Object.freeze({ colors: 8, filled: 8, layers: 4, empty: 2, mix: 'medium' });
export const mixes = ['light', 'medium', 'strong'];
export const clone = board => board.map(bottle => bottle.slice());
export const top = bottle => bottle.at(-1);
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
export const filledCount = p => p.filled === undefined ? p.colors : p.filled;
export const validParams = p => !!p && integer(p.colors, 2, 20) &&
    integer(filledCount(p), p.colors, 40) &&
    integer(p.layers, 3, 8) && integer(p.empty, 1, 6) && mixes.includes(p.mix);
export const validLegacyParams = p => validParams(p) && p.colors >= 3 && p.filled === undefined;


export function run(bottle) {
    let count = 0;
    while (count < bottle.length && bottle[bottle.length - count - 1] === top(bottle)) count++;
    return count;
}

export function complete(bottle, capacity) {
    return bottle.length === capacity && run(bottle) === capacity;
}

export const won = (board, capacity) => board.every(b => !b.length || complete(b, capacity));

export function pour(board, from, to, capacity) {
    if (from === to || !integer(from, 0, board.length - 1) || !integer(to, 0, board.length - 1)) return null;
    const source = board[from], target = board[to];
    if (!source.length || target.length >= capacity || (target.length && top(source) !== top(target))) return null;
    const count = Math.min(run(source), capacity - target.length);
    const next = board.slice();
    next[from] = source.slice(0, -count);
    next[to] = target.concat(source.slice(-count));
    return { board: next, count, color: top(source) };
}

export function validBoard(board, params, initial = false) {
    if (!validParams(params) || !Array.isArray(board) || board.length !== filledCount(params) + params.empty) return false;
    const counts = Array(params.colors).fill(0);
    for (const bottle of board) {
        if (!Array.isArray(bottle) || bottle.length > params.layers ||
            (initial && bottle.length && bottle.length !== params.layers)) return false;
        for (const color of bottle) {
            if (!integer(color, 0, params.colors - 1)) return false;
            counts[color]++;
        }
    }
    const filled = filledCount(params);
    const minimum = Math.floor(filled / params.colors) * params.layers;
    const maximum = Math.ceil(filled / params.colors) * params.layers;
    return counts.reduce((total, n) => total + n, 0) === filled * params.layers &&
        counts.every(n => n === minimum || n === maximum);
}
