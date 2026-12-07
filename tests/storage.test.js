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
