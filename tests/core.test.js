import test from 'node:test';
import { createHash } from 'node:crypto';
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
    assert.deepEqual(parseCode(codeOf(p, 0xffffffff)), { params: { ...p, filled: p.colors }, seed: 0xffffffff, version: 2 });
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

test('BS1 reproduces the exact 0.5.0 boards and certificates', () => {
    const fixtures = [
        ['BS1-3-3-1-0-00000001', '1f83648d48b5048b77c038ad9bd3f1ec73ebc93d9fe45dc8084188e2fa8eea54'],
        ['BS1-20-8-6-2-000000b1', 'b8912060eb0e431c9e14cd63608751c1a8c3b83e3580e0c05be926456596725e'],
        ['BS1-8-4-2-1-ffffffff', '8de03d72da9c838ce4a3b84c8e9c2c4c9d9bf2f97b01056289cb8f2fcdba1c40'],
    ];
    for (const [code, hash] of fixtures) {
        const { params, seed, version } = parseCode(code);
        assert.equal(version, 1);
        assert.equal(codeOf(params, seed, version), code);
        assert.equal(createHash('sha256').update(JSON.stringify(generate(params, seed, { version }))).digest('hex'), hash);
    }
    assert.equal(parseCode('BS1-2-8-1-2-00000000'), null);
    assert.equal(parseCode('BS2-2-8-1-2-00000000'), null);
    assert.equal(parseCode('BS2-8-7-8-1-2-00000000'), null);
});

test('all 570 color/filled pairs have certified, balanced fallback at both boundaries', () => {
    for (let colors = 2; colors <= 20; colors++)
        for (let filled = colors; filled <= 40; filled++)
            for (const [layers, empty] of [[3, 1], [8, 6]]) {
                const p = { colors, filled, layers, empty, mix: 'strong' };
                const level = generate(p, 945, { fallbackOnly: true });
                assert.equal(level.initial.length, filled + empty);
                assert.equal(level.initial.filter(bottle => bottle.length === layers).length, filled);
                assert.ok(verify(level.initial, p, level.certificate));
            }
});

test('two colors across 20–40 filled bottles with a single buffer', () => {
    for (let filled = 20; filled <= 40; filled++)
        for (let layers = 3; layers <= 8; layers++)
            for (const mix of ['light', 'medium', 'strong']) {
                const p = { colors: 2, filled, layers, empty: 1, mix };
                const level = generate(p, layers * filled);
                assert.ok(level.initial.filter(b => new Set(b).size === 2).length >= filled - 1);
                const game = start(level);
                for (const [a, b] of level.certificate) assert.ok(commit(game, a, b));
                const counts = game.board.filter(b => b.length).reduce((n, b) => { n[b[0]]++; return n; }, [0, 0]);
                assert.deepEqual(counts.sort((a, b) => a - b), [Math.floor(filled / 2), Math.ceil(filled / 2)]);
                assert.ok(won(game.board, layers) && validGame(game));
                assert.ok(undo(game));
                assert.ok(validGame(game));
            }
});

test('BS2 maximum fields remain reproducible across 300 seeds', () => {
    for (let seed = 0; seed < 300; seed++) {
        const p = { colors: seed % 2 ? 2 : 20, filled: 40, empty: 6, layers: 8, mix: 'strong' };
        const level = generate(p, seed);
        assert.equal(level.initial.length, 46);
        assert.ok(verify(level.initial, p, level.certificate));
        if (seed < 10) assert.deepEqual(level, generate(p, seed));
    }
});
