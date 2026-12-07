import test from 'node:test';
import assert from 'node:assert/strict';
import { localStore, keys, decode, resizeImage } from '../src/storage.js';
import { generate } from '../src/core/generator.js';
import { defaults } from '../src/core/game.js';
import { start, commit, undo } from '../src/core/history.js';

function memory() {
    const map = new Map([['foreign', 'untouched']]);
    return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
}

test('round trip after a move and undo, localized corruption, legacy settings and invalid fields', () => {
    const disk = memory();
    const store = localStore(() => disk);
    const level = generate(defaults, 14), game = start(level);
    commit(game, ...level.certificate[0]);
    assert.equal(store.write('game', game), null);
    assert.deepEqual(localStore(() => disk).read('game').value, game);
    undo(game);
    store.write('game', game);
    assert.deepEqual(localStore(() => disk).read('game').value, game);
    disk.setItem(keys.settings, JSON.stringify({ version: 1, value: { visual: { labels: true, colors: ['bad'] } } }));
    disk.setItem(keys.game, '{broken');
    assert.equal(store.read('game').error, 'corrupt');
    assert.equal(store.read('settings').value.visual.markers, true);
    assert.deepEqual(store.read('settings').value.visual.colors, []);
    assert.equal(disk.getItem(keys.game), '{broken');
    assert.equal(disk.getItem('foreign'), 'untouched');
    assert.equal(decode('{"version":9000,"value":null}', 'game').error, 'corrupt');
});

test('quota, unavailable storage, and explicit multi-tab isolation', () => {
    const disk = memory();
    const first = localStore(() => disk), second = localStore(() => disk);
    first.read('settings');
    second.read('settings');
    first.write('settings', { visual: { style: 'neon' } });
    assert.ok(second.changed(keys.settings));
    assert.equal(second.write('settings', {}), 'conflict');
    second.isolate();
    assert.equal(second.write('settings', {}), 'isolated');
    assert.equal(first.read('settings').value.visual.style, 'neon');
    second.resume();
    second.read('settings');
    assert.equal(second.write('settings', {}), null);
    const blocked = localStore(() => { throw new Error('disabled'); });
    assert.equal(blocked.read('game').error, 'unsaved');
    assert.equal(blocked.write('game', {}), 'unsaved');
    const full = localStore(() => ({ ...disk, setItem() { throw new Error('quota'); } }));
    assert.equal(full.write('settings', {}), 'unsaved');
});

test('background file restrictions precede decoding', async () => {
    await assert.rejects(resizeImage(new Blob(['<svg>'], { type: 'image/svg+xml' })));
    await assert.rejects(resizeImage(new Blob(['<html>not a PNG</html>'], { type: 'image/png' })));
    await assert.rejects(resizeImage(new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'image/png' })));
});

test('named profiles use separate localStorage and image keys', async () => {
    const { profileStorage } = await import('../src/storage.js');
    const disk = memory();
    const profileA = profileStorage('alice'), profileB = profileStorage('bob');
    const alice = localStore(() => disk, profileA.keys);
    const bob = localStore(() => disk, profileB.keys);
    alice.write('settings', { visual: { style: 'petals' } });
    assert.equal(bob.read('settings').value.visual.style, 'gems');
    assert.equal(bob.changed(profileA.keys.settings), false);
    assert.notEqual(profileA.imageKey('same'), profileB.imageKey('same'));
    assert.deepEqual(profileStorage('default-user').keys, keys);
});

test('0.5.0 saves migrate without changing board, undo history, or appearance', () => {
    const params = { colors: 8, empty: 2, layers: 4, mix: 'medium' };
    const level = generate(params, 101, { version: 1 });
    const game = start(level);
    commit(game, ...level.certificate[0]);
    assert.deepEqual(decode(JSON.stringify({ version: 2, value: game }), 'game').value, game);
    const { value } = decode(JSON.stringify({ version: 2, value: {
        generation: params, visual: { style: 'petals', shape: 'flask', markers: true },
    } }), 'settings');
    assert.deepEqual(value.generation, { ...params, filled: 8 });
    assert.equal(value.visual.style, 'petals');
    assert.equal(value.visual.markers, true);
    assert.equal(value.theme.preset, 'lagoon');
    assert.equal(value.selection.lift, true);
});

test('interface and selection preferences validate independently of the game', async () => {
    const { palettes } = await import('../src/ui/palettes.js');
    for (const colors of Object.values(palettes)) {
        assert.equal(colors.length, 20);
        assert.equal(new Set(colors).size, 20);
        assert.ok(colors.every(color => /^#[0-9a-f]{6}$/.test(color)));
    }
    const { value } = decode(JSON.stringify({ version: 3, value: {
        generation: { colors: 2, filled: 40, empty: 6, layers: 8, mix: 'strong' },
        selection: { enabled: false, glow: true, frameOpacity: 200, selectionImageId: 'data:image/svg+xml,bad' },
        theme: { preset: 'customTheme', panel: '#334455', buttonColor: 'url(file)', radius: 25, font: 'missing' },
    } }), 'settings');
    assert.equal(value.generation.filled, 40);
    assert.equal(value.selection.enabled, false);
    assert.equal(value.selection.glow, true);
    assert.equal(value.selection.frameOpacity, 70);
    assert.equal(value.selection.selectionImageId, '');
    assert.equal(value.theme.panel, '#334455');
    assert.equal(value.theme.buttonColor, '#20353b');
    assert.equal(value.theme.radius, 25);
    assert.equal(value.theme.font, 'systemFont');
});
