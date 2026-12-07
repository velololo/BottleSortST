import { clone, filledCount, integer, mixes, pour, run, same, top, validBoard, validLegacyParams, validParams, won } from './game.js';
import { random, shuffle } from './random.js';

export const generatorVersion = 2;

export function codeOf(p, seed, version = generatorVersion) {
    const suffix = `${p.layers}-${p.empty}-${mixes.indexOf(p.mix)}-${seed.toString(16).padStart(8, '0')}`;
    return version === 1 ? `BS1-${p.colors}-${suffix}` : `BS2-${p.colors}-${filledCount(p)}-${suffix}`;
}

export function parseCode(code) {
    const match = /^BS([12])-(\d{1,2})-(?:(\d{1,2})-)?([3-8])-([1-6])-([0-2])-([0-9a-f]{8})$/i.exec(code.trim());
    if (!match) return null;
    const [, format, colors, filled, layers, empty, mix, seed] = match;
    const version = Number(format);
    if ((version === 1) !== (filled === undefined)) return null;
    const params = { colors: +colors, layers: +layers, empty: +empty, mix: mixes[+mix] };
    if (version === 2) params.filled = +filled;
    const valid = version === 1 ? validLegacyParams : validParams;
    return valid(params) ? { params, seed: parseInt(seed, 16), version } : null;
}

// Move backwards from b into a, then require the actual forward move to restore both strands.
function predecessor(board, a, b, count, layers) {
    if (count > run(board[b]) || board[a].length + count > layers) return null;
    const previous = board.slice();
    previous[a] = board[a].concat(board[b].slice(-count));
    previous[b] = board[b].slice(0, -count);
    const forward = pour(previous, a, b, layers);
    if (forward?.count !== count || !same(forward.board[a], board[a]) ||
        !same(forward.board[b], board[b])) return null;
    return previous;
}

function cycle(board, indices, buffer, count, layers) {
    const moves = [];
    let next = board;
    const ring = [buffer, ...indices, buffer];
    for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1], b = ring[i];
        next = predecessor(next, a, b, count, layers);
        if (!next) return null;
        moves.unshift([a, b]);
    }
    return { board: next, moves };
}

// Each ring has distinct top colors. Reuse the same empty buffer between rings.
function reverseRings(board, indices, buffer, count, layers) {
    const byColor = new Map();
    for (const index of indices) {
        const color = top(board[index]);
        if (!byColor.has(color)) byColor.set(color, []);
        byColor.get(color).push(index);
    }
    let moves = [];
    while (byColor.size > 1) {
        const ring = Array.from(byColor, ([color, bottles]) => {
            const index = bottles.pop();
            if (!bottles.length) byColor.delete(color);
            return index;
        });
        const step = cycle(board, ring, buffer, count, layers);
        if (!step) return null;
        board = step.board;
        moves = step.moves.concat(moves);
    }
    return { board, moves };
}

export function verify(board, params, moves) {
    if (!validBoard(board, params, true) || won(board, params.layers)) return false;
    for (const [from, to] of moves) {
        const move = pour(board, from, to, params.layers);
        if (!move) return false;
        board = move.board;
    }
    return won(board, params.layers);
}

export function mixingScore(board) {
    return board.reduce((score, bottle) => score + Math.max(0, new Set(bottle).size - 1) * 3 +
        bottle.filter((color, i) => i > 0 && color !== bottle[i - 1]).length, 0);
}

export function generate(params, seed, { fallbackOnly = false, version = generatorVersion } = {}) {
    const legacy = version === 1;
    if ((version !== 1 && version !== generatorVersion) ||
        !(legacy ? validLegacyParams(params) : validParams(params)) || !integer(seed, 0, 0xffffffff)) throw new RangeError('Invalid level');
    const { colors, layers, empty, mix } = params;
    const next = random(seed);
    const filled = filledCount(params);
    const order = Array.from({ length: colors }, (_, i) => i);
    // Rotate the remainder among colors using the seed. BS1 keeps its exact PRNG sequence.
    if (!legacy) shuffle(order, next);
    const solved = shuffle(Array.from({ length: filled + empty }, (_, i) =>
        i < filled ? Array(layers).fill(order[i % colors]) : []), next);
    const full = [], buffers = [];
    solved.forEach((b, i) => (b.length ? full : buffers).push(i));
    const indices = shuffle(full.slice(), next);
    const portion = 1 + next(layers - 1);
    const fallback = legacy ? cycle(solved, indices, buffers[0], portion, layers)
        : reverseRings(solved, indices, buffers[0], portion, layers);
    if (!fallback || !verify(fallback.board, params, fallback.moves)) throw new Error('Invalid fallback');
    let best = fallback, bestScore = mixingScore(best.board);
    let candidate = { board: solved, moves: [] };
    const seen = new Set([JSON.stringify(solved)]);
    const attempts = { light: 12, medium: 56, strong: 112 }[mix];

    // Sample bounded sequences of exact reverse cycles, each ending at a full/empty checkpoint.
    for (let attempt = 0; !fallbackOnly && attempt < attempts; attempt++) {
        if (attempt % 14 === 0) candidate = { board: solved, moves: [] };
        const count = 1 + next(attempt % 14 === 0 && mix !== 'light' ? layers - 2 : layers - 1);
        if (!legacy && attempt % 14 === 0) {
            const step = reverseRings(solved, shuffle(full.slice(), next), buffers[next(buffers.length)], count, layers);
            if (step) candidate = step;
        }
        const distinct = new Set();
        const eligible = shuffle(full.slice(), next).filter(i => {
            const bottle = candidate.board[i], color = top(bottle);
            if (run(bottle) <= count || distinct.has(color)) return false;
            distinct.add(color);
            return true;
        });
        if (eligible.length < 2) continue;
        const size = attempt % 14 === 0 ? eligible.length : 2 + next(eligible.length - 1);
        const step = cycle(candidate.board, eligible.slice(0, size), buffers[next(buffers.length)], count, layers);
        if (!step) continue;
        const key = JSON.stringify(step.board);
        if (seen.has(key)) continue;
        seen.add(key);
        candidate = { board: step.board, moves: step.moves.concat(candidate.moves) };
        const score = mixingScore(candidate.board);
        if (score > bestScore) {
            best = candidate;
            bestScore = score;
        }
    }
    if (!verify(best.board, params, best.moves)) best = fallback;
    return { initial: clone(best.board), certificate: best.moves, seed, params: { ...params }, generatorVersion: version };
}
