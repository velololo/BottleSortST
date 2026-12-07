import test from 'node:test';
import assert from 'node:assert/strict';
import { pour, won, validBoard } from '../src/core/game.js';
import { generate, verify, codeOf, parseCode, mixingScore } from '../src/core/generator.js';
import { start, commit, undo, restart, validGame } from '../src/core/history.js';

test('maximal pours, capacity, invalid moves and win', () => {
    const board = [[0, 1, 1], [1, 1, 1], [], [0], [1, 1, 1, 1]];
    assert.deepEqual(pour(board, 0, 1, 4).board.slice(0, 2), [[0, 1], [1, 1, 1, 1]]);
    assert.equal(pour(board, 0, 2, 4).count, 2);
    for (const [a, b] of [[0, 0], [0, 3], [0, 4], [2, 0], [-1, 2]]) assert.equal(pour(board, a, b, 4), null);
    assert.deepEqual(board[0], [0, 1, 1]);
    assert.equal(won([[1, 1], []], 4), false);
    assert.equal(won([[1, 0, 1, 1], []], 4), false);
    assert.equal(won([[1, 1, 1, 1], []], 4), true);
});

test('all 648 parameter combinations, three seeds and all mixing modes', () => {
    for (let colors = 3; colors <= 20; colors++)
        for (let layers = 3; layers <= 8; layers++)
            for (let empty = 1; empty <= 6; empty++)
                for (const mix of ['light', 'medium', 'strong'])
                    for (const seed of [0, 127, 0xffffffff]) {
                        const p = { colors, layers, empty, mix };
                        const { initial, certificate } = generate(p, seed);
                        assert.ok(validBoard(initial, p, true));
                        assert.ok(verify(initial, p, certificate));
                    }
});

test('1,000 maximum-capacity seeds, diversity, deterministic codes, fallback and mixing', () => {
    const p = { colors: 20, layers: 8, empty: 1, mix: 'strong' };
    const seen = new Set();
    let rich = 0;
    for (let seed = 0; seed < 1000; seed++) {
        const level = generate(p, seed);
        assert.ok(verify(level.initial, p, level.certificate));
        seen.add(JSON.stringify(level.initial));
        if (level.initial.some(b => new Set(b).size > 2)) rich++;
        if (seed < 30) {
            const base = generate(p, seed, { fallbackOnly: true });
            assert.ok(verify(base.initial, p, base.certificate));
            assert.ok(mixingScore(level.initial) >= mixingScore(base.initial));
            assert.deepEqual(level, generate(p, seed));
        }
    }
    assert.equal(seen.size, 1000);
    assert.ok(rich >= 900);
    assert.deepEqual(parseCode(codeOf(p, 0xffffffff)), { params: p, seed: 0xffffffff });
    assert.equal(parseCode('BS1-00-8-1-2-00000000'), null);
});

test('validated history, undo after win, restart and corruption', () => {
    const level = generate({ colors: 9, layers: 4, empty: 2, mix: 'medium' }, 502);
    const game = start(level);
    for (const [from, to] of level.certificate) {
        assert.ok(commit(game, from, to));
        assert.ok(validBoard(game.board, game.params));
    }
    assert.ok(won(game.board, 4));
    assert.ok(validGame(game));
    assert.ok(undo(game));
    assert.ok(validGame(game));
    const bad = structuredClone(game);
    bad.history[0][2] = 100;
    assert.equal(validGame(bad), false);
    restart(game);
    assert.deepEqual(game.board, level.initial);
    assert.deepEqual(game.history, []);
});

test('strong mixing increases the diversity heuristic in aggregate', () => {
    const p = { colors: 20, layers: 8, empty: 1 };
    const total = mix => Array.from({ length: 60 }, (_, seed) =>
        mixingScore(generate({ ...p, mix }, seed).initial)).reduce((sum, score) => sum + score);
    assert.ok(total('strong') > total('light'));
});
