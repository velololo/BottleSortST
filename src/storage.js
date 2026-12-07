import { validGame } from './core/history.js';
import { sanitize } from './preferences.js';

export const keys = { game: 'bsort:game', settings: 'bsort:settings' };
const schema = 3;

export function profileStorage(handle) {
    const scope = handle && handle !== 'default-user' ? encodeURIComponent(handle) + ':' : '';
    return {
        keys: scope ? { game: 'bsort:' + scope + 'game', settings: 'bsort:' + scope + 'settings' } : keys,
        imageKey: id => scope + (id || 'current'),
    };
}

export function decode(raw, kind) {
    if (raw === null) return { value: kind === 'settings' ? sanitize() : null };
    try {
        const { version, value } = JSON.parse(raw);
        if (version !== 1 && version !== 2 && version !== schema) throw new Error('schema');
        if (kind === 'settings' && value && typeof value === 'object' && !Array.isArray(value)) {
            return { value: sanitize(value, version === 1) };
        }
        if (kind === 'game' && validGame(value)) return { value };
    } catch {
        // Leave the original record in storage until the player replaces it.
    }
    return { value: kind === 'settings' ? sanitize() : null, error: 'corrupt' };
}

export function localStore(storage, keysForProfile = keys) {
    const seen = new Map();
    let isolated = false;
    return {
        keys: keysForProfile,
        read(kind) {
            try {
                const raw = storage().getItem(keysForProfile[kind]);
                seen.set(kind, raw);
                return decode(raw, kind);
            } catch {
                return { ...decode(null, kind), error: 'unsaved' };
            }
        },
        write(kind, value) {
            if (isolated) return 'isolated';
            try {
                const access = storage(), key = keysForProfile[kind];
                const current = access.getItem(key);
                if (seen.has(kind) && current !== seen.get(kind)) return 'conflict';
                const raw = JSON.stringify({ version: schema, value });
                access.setItem(key, raw);
                seen.set(kind, raw);
                return null;
            } catch {
                return 'unsaved';
            }
        },
        changed(key) {
            const kind = Object.keys(keysForProfile).find(kind => keysForProfile[kind] === key);
            return !isolated && (key === null
                ? [...seen.values()].some(value => value !== null)
                : Boolean(kind) && storage().getItem(key) !== seen.get(kind));
        },
        isolate() { isolated = true; },
        resume() { isolated = false; },
    };
}

function imageTransaction(mode, operate) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open('bsort:images', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('backgrounds');
        open.onerror = () => reject(open.error);
        open.onblocked = () => reject(new Error('IndexedDB blocked'));
        open.onsuccess = () => {
            const db = open.result;
            try {
                const tx = db.transaction('backgrounds', mode);
                const request = operate(tx.objectStore('backgrounds'));
                tx.oncomplete = () => { db.close(); resolve(request.result); };
                tx.onabort = () => { db.close(); reject(tx.error); };
            } catch (error) {
                db.close();
                reject(error);
            }
        };
    });
}

const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const signature = async (blob) => {
    const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    if (bytes.length < 12) return false;
    const prefix = String.fromCharCode(...bytes);
    if (blob.type === 'image/png') return prefix.startsWith('\x89PNG\r\n\x1a\n');
    if (blob.type === 'image/jpeg') return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    return prefix.startsWith('RIFF') && prefix.slice(8) === 'WEBP';
};

export async function resizeImage(file) {
    if (!file || !imageTypes.includes(file.type) || file.size > 10 * 1024 * 1024 || !(await signature(file))) {
        throw new Error('Invalid image');
    }
    const bitmap = await createImageBitmap(file);
    try {
        const ratio = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
        canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return await new Promise((resolve, reject) => canvas.toBlob(
            blob => blob ? resolve(blob) : reject(new Error('Image encoding failed')), 'image/webp', 0.88));
    } finally {
        bitmap.close();
    }
}

export const getImage = async (key = 'current') => {
    const blob = await imageTransaction('readonly', store => store.get(key));
    if (!(blob instanceof Blob) || !imageTypes.includes(blob.type) || !(await signature(blob))) return null;
    // A valid header alone does not guarantee that the stored file can be displayed.
    try {
        const bitmap = await createImageBitmap(blob);
        bitmap.close();
        return blob;
    } catch {
        return null;
    }
};
export const putImage = (blob, key = 'current') => imageTransaction('readwrite', store => blob
    ? store.put(blob, key) : store.delete(key));
