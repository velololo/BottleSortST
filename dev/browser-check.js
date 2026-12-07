import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, extname, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { complete, pour } from '../src/core/game.js';
import { generate, codeOf } from '../src/core/generator.js';

const root = resolve(import.meta.dirname, '..');
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const server = createServer(async (req, res) => {
    try {
        const pathname = new URL(req.url, 'http://localhost').pathname;
        if (pathname === '/dev/host-fixture') {
            return res.writeHead(200, { 'Content-Type': mime['.html'] })
                .end('<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><body></body>');
        }
        const path = resolve(root, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
        if (!path.startsWith(root + sep)) return res.writeHead(404).end();
        const data = await readFile(path);
        res.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream' }).end(data);
    } catch { res.writeHead(404).end(); }
});
const st = process.env.BSORT_ST_URL;
if (!st) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
}
const origin = st ? new URL(st).origin : `http://127.0.0.1:${server.address().port}`;
const profile = await mkdtemp(join(tmpdir(), 'bsort-browser-'));
const chrome = spawn(process.env.CHROMIUM || 'chromium', [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--disable-background-networking',
    '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

async function eventually(fn, label, timeout = 10000) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
        const result = await fn();
        if (result) return result;
        await delay(45);
    }
    throw new Error('Timed out: ' + label);
}
let browser;
const errors = [], external = [];
try {
    const port = await eventually(async () => {
        try { return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; }
        catch { return false; }
    }, 'Chromium DevTools port');
    const base = `http://127.0.0.1:${port}`;
    const targets = await (await fetch(base + '/json/list')).json();
    const clients = [];
    async function peer(url) {
        const socket = new WebSocket(url);
        clients.push(socket);
        await once(socket, 'open');
        let id = 0;
        const pending = new Map(), listeners = new Map();
        socket.addEventListener('message', ({ data }) => {
            const response = JSON.parse(data);
            if (response.id) {
                pending.get(response.id)?.(response);
                pending.delete(response.id);
            } else listeners.get(response.method)?.(response.params);
        });
        return {
            on(method, fn) { listeners.set(method, fn); },
            call(method, params = {}) {
                const request = ++id;
                return new Promise((resolve, reject) => {
                    pending.set(request, data => data.error ? reject(new Error(data.error.message)) : resolve(data.result));
                    socket.send(JSON.stringify({ id: request, method, params }));
                });
            },
        };
    }
    browser = clients;
    const client = await peer(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    const { call } = client;
    async function evaluate(expression, session = client) {
        const result = await session.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        return result.result.value;
    }
    async function tap(selector) {
        await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    }
    async function pointer(selector) {
        const point = await wait(`(() => {
            const node = document.querySelector(${JSON.stringify(selector)});
            if (!node) return null;
            node.scrollIntoView({ block: 'center', inline: 'nearest' });
            const r = node.getBoundingClientRect();
            const x = r.x + r.width / 2, y = r.y + r.height / 2;
            return node.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
        })()`, 'reachable control ' + selector, 4000);
        for (const type of ['mousePressed', 'mouseReleased']) {
            await call('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 });
        }
    }
    const wait = (expression, label, timeout) => eventually(() => evaluate(expression), label, timeout);
    const moves = () => evaluate('JSON.parse(localStorage.getItem("bsort:game")).value.history.length');
    const state = () => evaluate('localStorage.getItem("bsort:game")');
    const cellByIndex = i => `.bsort-grid [data-bsort-index="${i}"]`;
    const clickCell = i => tap(cellByIndex(i));
    const tab = name => tap('#bsort-tab-' + name);
    const choose = (index, value) => evaluate(`
        (() => { const input = document.querySelectorAll('.bsort-config select')[${index}];
        input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const press = async key => {
        await call('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: key === 'Escape' ? 27 : 13 });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key });
    };
    client.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
        errors.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
    });
    client.on('Network.requestWillBeSent', ({ request: { url } }) => {
        if (!url.startsWith(origin + '/') && !/^(data:|blob:)/.test(url)) external.push(url);
    });
    await Promise.all(['Runtime.enable', 'Network.enable', 'Page.enable'].map(method => call(method)));
    await call('Page.navigate', { url: st || origin + '/dev/' });
    if (st) {
        const install = process.env.BSORT_INSTALL_URL;
        if (install) {
            await wait('!!document.getElementById("extensionsMenuButton") && !document.querySelector("dialog[open]")', 'SillyTavern ready for Git installation', 60000);
            const installing = evaluate(`(async () =>
                (await import('/scripts/extensions.js')).installExtension(${JSON.stringify(install)}, false))()`);
            await wait('!!document.querySelector("dialog[open] .popup-button-ok")', 'ST third-party installation confirmation');
            await pointer('dialog[open] .popup-button-ok');
            assert.equal(await installing, true, 'ST Git installation returned success');
            const previousDocument = await evaluate('performance.timeOrigin');
            await call('Page.reload');
            await wait(`performance.timeOrigin !== ${previousDocument}`, 'new document after installation');
            console.log('SillyTavern Git installation via native installer and reload passed.');
        }
        await wait('document.querySelectorAll("#bsort-wand-launch").length === 1', 'actual ST manifest activation', 60000);
        await wait('!document.querySelector("dialog[open]")', 'SillyTavern finished startup', 60000);
        const script = await evaluate('Array.from(document.scripts).find(s => s.src.endsWith("/SillyTavern-BottleSort/index.js"))?.src');
        assert.ok(script, 'ST loaded the static entry module');
        if (process.env.BSORT_HOOKLESS) {
            assert.equal(await evaluate(`(async () => {
                const manifest = await (await fetch(new URL('manifest.json', ${JSON.stringify(script)}))).json();
                return Object.hasOwn(manifest, 'hooks');
            })()`), false, 'local ST fixture has no activation hook for Bottle Sort');
        }

        await evaluate(`(async () => { const module = await import(${JSON.stringify(script)});
            await module.activate(); await module.activate(); })()`);
        assert.equal(await evaluate('document.querySelectorAll("#bsort-wand-launch").length'), 1);
        await wait('document.querySelector("#extensionsMenuButton")?.getBoundingClientRect().width > 0', 'native wand visible');
        await pointer('#extensionsMenuButton');
        await wait('document.querySelector("#bsort-wand-launch").getBoundingClientRect().width > 0', 'native menu visible');
        await pointer('#bsort-wand-launch');
        await wait('document.querySelectorAll(".bsort-cell").length === 10', 'initial ST board');
        await pointer('.bsort-close');
        assert.equal(await evaluate('document.querySelector(".bsort-window").open'), false);
        assert.equal(await evaluate('document.activeElement.id'), 'extensionsMenuButton');
        assert.equal(await evaluate('!!document.querySelector("#extensions_settings #bsort-settings-launch")'), true);
        await pointer('#extensions-settings-button .drawer-toggle');
        await wait('document.querySelector("#bsort-settings-launch").getBoundingClientRect().width > 0', 'ST extensions settings visible');
        await pointer('#bsort-settings-launch');
        assert.equal(await evaluate('document.querySelector(".bsort-window").open'), true);
        for (const theme of ['Dark Lite', 'Azure']) {
            await evaluate(`(() => {
                const themes = document.getElementById('themes');
                themes.value = ${JSON.stringify(theme)};
                if (themes.value !== ${JSON.stringify(theme)}) throw new Error('Missing built-in theme');
                themes.dispatchEvent(new Event('change', { bubbles: true }));
            })()`);
            assert.equal(await evaluate('getComputedStyle(document.querySelector(".bsort-window")).backgroundColor'), 'rgb(22, 39, 44)');
        }
        await tap('.bsort-settings');
        await tab('look');
        assert.equal(await evaluate(`Array.from(document.querySelector('[data-bsort-field=completedOrder]').options,
            option => option.value).join(',')`), 'keep,top,bottom');
        assert.ok(await evaluate('document.querySelector(".bsort-image-notice").hidden'));
        await tab('selection');
        assert.ok(await evaluate(`(() => {
            const checkbox = document.querySelector('.bsort-toggle input');
            const range = document.querySelector('.bsort-config input[type=range]');
            const upload = document.querySelector('.bsort-config .bsort-primary');
            return getComputedStyle(checkbox, '::before').content === 'none' &&
                checkbox.offsetWidth === 22 && range.offsetHeight >= 44 && upload.offsetHeight >= 44;
        })()`));
        await press('Escape');
        await press('Escape');
        assert.equal(await evaluate('document.activeElement.id'), 'bsort-settings-launch');
        await evaluate(`(async () => (await import(${JSON.stringify(script)})).deactivate())()`);
        assert.equal(await evaluate('!!document.querySelector("#bsort-root, #bsort-wand-launch, #bsort-settings-launch")'), false);
        assert.equal(await evaluate('typeof SillyTavern.getContext().getCurrentLocale'), 'function');
        console.log('SillyTavern live smoke: native module loader, wand and settings launchers, game worker, two built-in themes, idempotency, cleanup.');
    } else {
        await wait('document.querySelectorAll(".bsort-cell").length === 10', 'initial board');
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        await wait('document.querySelector(".bsort-window").dataset.bsortStill === "true"', 'live reduced-motion preference');
        const p = { colors: 20, filled: 40, empty: 6, layers: 8, mix: 'strong' };
        const level = generate(p, 177);
        const runs = level.initial.reduce((n, b) => n + b.filter((color, i) => i === 0 || color !== b[i - 1]).length, 0);
        await tap('.bsort-settings');
        await evaluate(`(() => {
            const inputs = document.querySelectorAll('.bsort-config input[type=number]');
            inputs[0].value = '2'; inputs[0].dispatchEvent(new Event('change'));
            if (inputs[1].value !== '8' || inputs[1].min !== '2') throw new Error('Independent unique colors');
            inputs[1].value = '40'; inputs[1].dispatchEvent(new Event('change'));
            if (inputs[0].value !== '2' || inputs[4].value !== '42' || inputs[4].min !== '41') throw new Error('Independent filled bottles');
            inputs[4].value = '46'; inputs[4].dispatchEvent(new Event('change'));
            if (inputs[3].value !== '6') throw new Error('Bottle / empty count sync');
        })()`);
        const generated = performance.now();
        await evaluate(`
            document.querySelector('.bsort-level-code').value = ${JSON.stringify(codeOf(p, 177))};
            document.querySelector('.bsort-config .bsort-actions button:last-child').click()
        `);
        await wait('document.querySelectorAll(".bsort-cell").length === 46', '46 bottle board');
        console.log(`Maximum board worker + render + polling: ${Math.round(performance.now() - generated)} ms`);
        assert.deepEqual(JSON.parse(await state()).value.initial, level.initial);
        assert.equal(await evaluate('document.querySelector(".bsort-window").dataset.bsortStill'), 'true');
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
        for (const [width, height] of [[360, 800], [390, 844], [844, 390], [768, 1024], [1920, 1080]]) {
            await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1000 });
            await delay(80);
            const layout = await evaluate(`(() => {
                const scroll = document.querySelector('.bsort-scroll');
                const buttons = [...document.querySelectorAll('.bsort-close,.bsort-settings,.bsort-footer button')];
                return { width: scroll.scrollWidth, client: scroll.clientWidth, fit: buttons.every(button => {
                    const r = button.getBoundingClientRect();
                    return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.width >= 44 && r.height >= 44;
                }), taps: [...document.querySelectorAll('.bsort-cell')].every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44) };
            })()`);
            assert.equal(layout.width, layout.client, 'board horizontal overflow at ' + width);
            assert.ok(layout.fit && layout.taps, 'controls fit at ' + width);
            if (width === 390 || width === 844) {
                const index = level.initial.findIndex(b => b.length);
                const point = await evaluate(`(() => {
                    const cell = document.querySelectorAll('.bsort-cell')[${index}];
                    cell.scrollIntoView({ block: 'center' });
                    const r = cell.getBoundingClientRect();
                    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
                })()`);
                for (const pressed of [true, false]) {
                    await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
                    await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    await wait(`document.querySelectorAll('.bsort-cell')[${index}].getAttribute('aria-pressed') === '${pressed}'`, 'mobile selection');
                }
                await tap('.bsort-settings');
                await tab('game');
                assert.ok(await evaluate(`(() => {
                    const scroller = document.querySelector('.bsort-scroll');
                    return scroller.scrollWidth === scroller.clientWidth &&
                        [...scroller.querySelectorAll('input[type=number],select,button')].every(el => el.offsetHeight >= 44);
                })()`));
                await tap('.bsort-settings');
            }
        }
        await tap('.bsort-settings');
        await tab('look');
        const before = await state();
        for (let style = 1; style <= 5; style++) for (let shape = 1; shape <= 3; shape++) {
            await tap(`.bsort-cards:nth-child(n) button:nth-child(${style})`);
            await tap(`.bsort-config fieldset:nth-of-type(2) button:nth-child(${shape})`);
            await tap('.bsort-settings');
            const visuals = await evaluate(`(() => {
                const ids = [...document.querySelectorAll('.bsort-cell [id]')].map(x => x.id);
                return { count: ids.length, unique: ids.length === new Set(ids).size,
                refs: [...document.querySelectorAll('.bsort-cell [clip-path]')].every(node => !!document.getElementById(node.getAttribute('clip-path').slice(5, -1))) };
            })()`);
            assert.ok(visuals.unique && visuals.refs && visuals.count === p.filled * 2 + p.empty * 2 + runs * 2);
            assert.equal(await state(), before);
            await tap('.bsort-settings');
        }

        await evaluate('document.querySelectorAll(".bsort-toggle input")[2].click()');
        assert.ok(await evaluate('document.querySelector(".bsort-status").textContent.includes("built-in palette")'));
        await evaluate(`(() => {
            for (let i = 0; i < 20; i++) document.querySelector('.bsort-palette .bsort-actions button:first-child').click();
            const swatch = document.querySelector('.bsort-swatch input[type=text]');
            swatch.value = '#ff7733'; swatch.dispatchEvent(new Event('change'));
            document.querySelector('.bsort-toggle input').click();
        })()`);
        await tap('.bsort-settings');
        assert.equal(await evaluate('document.querySelectorAll(".bsort-cell text").length'), runs);
        assert.ok(await evaluate(`!!document.querySelector('.bsort-cell [stop-color="#ff7733"]')`));
        assert.equal(await state(), before);
        await tap('.bsort-settings');

        async function uploadPNG() {
            await evaluate(`(async () => {
            const canvas = Object.assign(document.createElement('canvas'), { width: 2000, height: 300 });
            const context = canvas.getContext('2d'); context.fillStyle = '#5c8777'; context.fillRect(0, 0, 1000, 300);
            const blob = await new Promise(resolve => canvas.toBlob(resolve));
            const files = new DataTransfer(); files.items.add(new File([blob], 'local.png', { type: 'image/png' }));
            const input = document.querySelector('.bsort-config input[type=file]');
            input.files = files.files; input.dispatchEvent(new Event('change'));
            })()`);
        }
        await uploadPNG();
        await wait('document.querySelector(".bsort-window").style.getPropertyValue("--bsort-image").includes("blob:")', 'background loaded');
        assert.equal(await evaluate(`(async () => {
            const id = JSON.parse(localStorage.getItem('bsort:settings')).value.visual.imageId;
            const blob = await (await import('/src/storage.js')).getImage(id);
            const bitmap = await createImageBitmap(blob); const width = bitmap.width; bitmap.close(); return width;
        })()`), 1920);
        const imageMode = 'document.querySelector(".bsort-window").dataset.bsortBackground';
        const imageStyle = 'document.querySelector(".bsort-window").style.getPropertyValue("--bsort-image")';
        const notice = 'document.querySelector(".bsort-image-notice")';
        const visualSettings = () => evaluate('JSON.parse(localStorage.getItem("bsort:settings")).value.visual');
        async function reloadBoard() {
            const previousDocument = await evaluate('performance.timeOrigin');
            await call('Page.reload');
            await wait(`performance.timeOrigin !== ${previousDocument} && document.querySelectorAll(".bsort-cell").length === 46`, 'reloaded board');
        }
        async function openAppearance() {
            await tap('.bsort-settings');
            await tab('look');
        }
        const deleteBackground = () => tap('.bsort-config fieldset:nth-of-type(3) .bsort-actions button:last-child');
        const chooseBackground = value => choose(0, value);
        const showMissing = () => wait(`!${notice}.hidden && ${imageMode} === "dark"`, 'missing image fallback');
        async function assertNoticeCleared() {
            assert.equal(await evaluate(notice + '.hidden'), true);
            assert.equal(await evaluate('document.querySelector(".bsort-warning").hidden'), true);
        }
        const modernId = (await visualSettings()).imageId;
        await evaluate(`(() => {
            const obj = JSON.parse(localStorage.getItem('bsort:settings'));
            obj.version = 2;
            localStorage.setItem('bsort:settings', JSON.stringify(obj));
        })()`);
        await reloadBoard();
        await wait(imageStyle + '.includes("blob:")', 'UUID image migrated from schema 2');
        assert.equal((await visualSettings()).imageId, modernId);
        await evaluate(`(async () => {
            const { getImage, putImage } = await import('/src/storage.js');
            const obj = JSON.parse(localStorage.getItem('bsort:settings'));
            await putImage(await getImage(obj.value.visual.imageId), 'current');
            obj.version = 1;
            delete obj.value.visual.imageId;
            localStorage.setItem('bsort:settings', JSON.stringify(obj));
        })()`);
        await reloadBoard();
        await wait(imageStyle + '.includes("blob:")', 'legacy fixed-key background migrated');
        await openAppearance();
        await deleteBackground();
        await wait(imageMode + ' === "dark"', 'legacy background deleted');
        await wait(`(async () => !(await (await import('/src/storage.js')).getImage('current')))()`, 'legacy blob removed');
        await assertNoticeCleared();

        // Successful upload, explicit delete and switching away each clear their own image error.
        for (const action of ['upload', 'delete', 'switch', 'dismiss', 'expire']) {
            await chooseBackground('image');
            await showMissing();
            assert.equal((await visualSettings()).imageId, '');
            assert.equal(await evaluate("document.querySelector('[data-bsort-field=background]').value"), 'dark');
            if (action === 'upload') {
                await uploadPNG();
                await wait(imageStyle + '.includes("blob:")', 'healthy upload after missing file');
                const id = (await visualSettings()).imageId;
                assert.notEqual(id, '');
                // Browser eviction of IndexedDB data while local settings survive.
                await evaluate(`(async () => (await import('/src/storage.js')).putImage(null, ${JSON.stringify(id)}))()`);
                await assertNoticeCleared();
                await tap('.bsort-close');
                await tap('#bsort-dev-launch');
                await showMissing();
                assert.equal((await visualSettings()).imageId, '');
                await tap('.bsort-image-notice button');
                await openAppearance();
            } else if (action === 'delete') {
                await deleteBackground();
            } else if (action === 'switch') {
                await chooseBackground('solid');
                assert.equal(await evaluate(imageMode), 'solid');
                await chooseBackground('dark');
            } else if (action === 'dismiss') {
                await tap('.bsort-image-notice button');
            } else {
                await wait(notice + '.hidden', 'image error expires', 8000);
            }
            await assertNoticeCleared();
        }
        await uploadPNG();
        await wait(imageStyle + '.includes("blob:")', 'background re-uploaded');
        const damagedId = (await visualSettings()).imageId;
        await evaluate(`(async () => {
            const { putImage } = await import('/src/storage.js');
            const headerOnly = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]);
            await putImage(new Blob([headerOnly], { type: 'image/png' }), ${JSON.stringify(damagedId)});
        })()`);
        await reloadBoard();
        await showMissing();
        assert.equal((await visualSettings()).imageId, '');
        await tap('.bsort-image-notice button');
        await openAppearance();
        await uploadPNG();
        await wait(imageStyle + '.includes("blob:")', 'saved background before metadata clearing');
        const intactId = (await visualSettings()).imageId;
        const settingsBeforeClear = await evaluate('localStorage.getItem("bsort:settings")');
        await evaluate('localStorage.removeItem("bsort:settings")');
        await reloadBoard();
        assert.equal(await evaluate(imageMode), 'dark');
        await assertNoticeCleared();
        assert.ok(await evaluate(`(async () => Boolean(await (await import('/src/storage.js')).getImage(${JSON.stringify(intactId)})))()`));
        await evaluate(`localStorage.setItem("bsort:settings", ${JSON.stringify(settingsBeforeClear)})`);
        await reloadBoard();
        await wait(imageStyle + '.includes("blob:")', 'orphaned blob usable when matching metadata is restored');
        await openAppearance();
        await deleteBackground();
        await wait(imageMode + ' === "dark"', 'UUID background deleted');
        await wait(`(async () => !(await (await import('/src/storage.js')).getImage(${JSON.stringify(intactId)})))()`, 'UUID blob removed');
        await assertNoticeCleared();
        assert.equal(await state(), before);
        await tab('selection');
        await uploadPNG();
        const selectionImage = 'document.querySelector(".bsort-window").style.getPropertyValue("--bsort-selection-image")';
        await wait(selectionImage + '.includes("blob:")', 'selection image loaded');
        assert.equal(await evaluate(`(async () => {
            const id = JSON.parse(localStorage.getItem('bsort:settings')).value.selection.selectionImageId;
            const blob = await (await import('/src/storage.js')).getImage(id);
            const bitmap = await createImageBitmap(blob);
            const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
            const context = canvas.getContext('2d'); context.drawImage(bitmap, -bitmap.width + 1, 0);
            bitmap.close();
            return context.getImageData(0, 0, 1, 1).data[3];
        })()`), 0);
        await tap('.bsort-toggle input');
        assert.equal(await evaluate(selectionImage), 'none');
        assert.equal(await evaluate('getComputedStyle(document.querySelector(".bsort-preview .bsort-cell")).boxShadow'), 'none');
        await tap('.bsort-toggle input');
        assert.ok((await evaluate(selectionImage)).startsWith('url("blob:'));
        await tap('.bsort-close');
        await tap('#bsort-dev-launch');
        await wait(selectionImage + '.includes("blob:")', 'selection image persisted');
        await tap('.bsort-settings');
        await tab('selection');
        await evaluate('document.querySelector(".bsort-config fieldset:nth-of-type(4) .bsort-actions button:last-child").click()');
        await wait(selectionImage + ' === "none"', 'selection image removed');
        await tab('theme');
        await choose(0, 'linen');
        assert.equal(await evaluate('getComputedStyle(document.querySelector(".bsort-window")).backgroundColor'), 'rgb(245, 235, 224)');
        await evaluate(`(() => {
            document.body.style.setProperty('--SmartThemeBlurTintColor', '#eeccaa');
            const globalStyles = document.createElement('style');
            globalStyles.textContent = 'button,input,select{border-radius:0;background:#f06;color:black;height:8px} input[type=checkbox]::before{content:"host"}';
            document.head.append(globalStyles);
        })()`);
        await choose(0, 'inheritTheme');
        assert.equal(await evaluate('getComputedStyle(document.querySelector(".bsort-window")).backgroundColor'), 'rgb(238, 204, 170)');
        assert.ok(await evaluate(`[...document.querySelectorAll('.bsort-config select,.bsort-config input[type=range],.bsort-config button')]
            .every(control => control.getBoundingClientRect().height >= 44)`));
        await evaluate('document.querySelector(".bsort-config > button:last-child").click()');
        assert.equal(await evaluate('getComputedStyle(document.querySelector(".bsort-window")).backgroundColor'), 'rgb(22, 39, 44)');
        assert.equal(await state(), before);
        await tab('motion');
        await choose(0, 'slow');
        await tap('.bsort-settings');
        const [from, to] = level.certificate[0];
        await pointer(`.bsort-cell:nth-child(${from + 1})`);
        await pointer(`.bsort-cell:nth-child(${to + 1})`);
        await wait('!!document.querySelector(".bsort-traveling")', 'animated bottle');
        for (let i = 0; i < 10; i++) await clickCell(i);
        assert.equal(await moves(), 1);
        await tap('.bsort-close');
        assert.equal(await evaluate('document.querySelector(".bsort-effects").childElementCount'), 0);
        assert.equal(await evaluate('document.activeElement.id'), 'bsort-dev-launch');
        await tap('#bsort-dev-launch');
        assert.equal(await moves(), 1);
        const secondMove = level.certificate[1];
        await clickCell(secondMove[0]);
        await clickCell(secondMove[1]);
        await wait('!!document.querySelector(".bsort-traveling")', 'second animated bottle');
        await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await wait('!document.querySelector(".bsort-traveling")', 'resize cancels animation', 600);
        assert.equal(await moves(), 2);
        await call('Page.reload');
        await wait('document.querySelectorAll(".bsort-cell").length === 46', 'reload recovery');
        assert.equal(await moves(), 2);
        await tap('.bsort-footer button:first-child');
        assert.equal(await moves(), 1);
        assert.equal(await evaluate('document.querySelector(".bsort-window").open'), true, 'Escape only closes the top modal');
        await tap('.bsort-footer button:nth-child(2)');
        await wait('document.querySelector(".bsort-question").open', 'restart confirmation');
        await press('Escape');
        await wait('!document.querySelector(".bsort-question").open', 'Escape closes confirmation');
        assert.equal(await moves(), 1);
        assert.equal(await evaluate('document.querySelector(".bsort-window").open'), true, 'Escape only closes the top modal');
        await tap('.bsort-footer button:nth-child(2)');
        await tap('.bsort-question .bsort-primary');
        assert.equal(await moves(), 0);

        await tap('.bsort-settings');
        await tab('motion');
        await choose(1, 'ru');
        assert.equal(await evaluate('document.querySelector("#bsort-title").textContent'), 'Бутылочки');
        await choose(0, 'off');
        await tab('game');
        const hard = { colors: 20, layers: 8, empty: 1, mix: 'strong' };
        const hardLevel = generate(hard, 211, { version: 1 });
        await evaluate(`
            document.querySelector('.bsort-level-code').value = ${JSON.stringify(codeOf(hard, 211, 1))};
            document.querySelector('.bsort-config .bsort-actions button:last-child').click()
        `);
        await wait('document.querySelectorAll(".bsort-cell").length === 21', '21 bottle board');
        assert.deepEqual(JSON.parse(await state()).value.initial, hardLevel.initial);
        assert.equal(JSON.parse(await state()).value.generatorVersion, 1);
        assert.equal(await evaluate('document.querySelector(".bsort-window").open'), true, 'dialog still open after import');
        // The narrow Russian status must transition from one line to multiple
        // without changing the scroll area or grid position.
        await call('Emulation.setDeviceMetricsOverride', { width: 360, height: 900, deviceScaleFactor: 1, mobile: true });
        await delay(80);
        const geometry = () => evaluate(`(() => {
            const status = document.querySelector('.bsort-status');
            const range = document.createRange();
            range.selectNodeContents(status);
            const scroll = document.querySelector('.bsort-scroll');
            return { lines: new Set([...range.getClientRects()].map(r => r.top)).size,
                statusHeight: status.offsetHeight, gridTop: document.querySelector('.bsort-grid').getBoundingClientRect().top,
                scrollHeight: scroll.clientHeight, scrollTop: scroll.scrollTop };
        })()`);
        const { lines: beforeLines, ...beforeSelection } = await geometry();
        const selectable = hardLevel.initial.findIndex(b => b.length);
        await clickCell(selectable);
        const { lines: afterLines, ...afterSelection } = await geometry();
        assert.ok(afterLines > beforeLines, 'selection status must wrap to an extra line');
        assert.deepEqual(afterSelection, beforeSelection, 'wrapping instructions do not move the board');
        await clickCell(selectable);
        const { lines: clearedLines, ...clearedSelection } = await geometry();
        assert.equal(clearedLines, beforeLines);
        assert.deepEqual(clearedSelection, beforeSelection, 'clearing selection does not move the board');
        if (process.env.BSORT_SCREENSHOT) {
            await delay(120);
            const { data } = await call('Page.captureScreenshot', { format: 'png' });
            await writeFile(process.env.BSORT_SCREENSHOT, Buffer.from(data, 'base64'));
        }
        const visibleOrder = () => evaluate(`[...document.querySelectorAll('.bsort-grid .bsort-cell')]
            .map(cell => Number(cell.dataset.bsortIndex))`);
        const modelOrder = hardLevel.initial.map((_, i) => i);
        const completed = layout => modelOrder.filter(i => complete(layout[i], hard.layers));
        const groupedOrder = (layout, atTop) => {
            const done = completed(layout);
            const rest = modelOrder.filter(i => !done.includes(i));
            return atTop ? done.concat(rest) : rest.concat(done);
        };
        async function chooseOrder(value, speed) {
            await tap('.bsort-settings');
            if (speed) {
                await tab('motion');
                await choose(0, speed);
            }
            await tab('look');
            await evaluate(`(() => {
                const select = document.querySelector('[data-bsort-field=completedOrder]');
                select.value = ${JSON.stringify(value)};
                select.dispatchEvent(new Event('change'));
            })()`);
            await tap('.bsort-settings');
        }
        assert.deepEqual(await visibleOrder(), modelOrder);
        const initialSave = await state();
        await chooseOrder('top');
        assert.equal(await state(), initialSave);
        let layout = hardLevel.initial;
        let nextMove = 0;
        while (true) {
            const [a, b] = hardLevel.certificate[nextMove++];
            const result = pour(layout, a, b, hard.layers).board;
            if (completed(result).join() !== completed(layout).join()) {
                await chooseOrder('top', 'slow');
                const beforeAnimation = await visibleOrder();
                await clickCell(a);
                await clickCell(b);
                await wait('!!document.querySelector(".bsort-traveling")', 'finishing pour animation started');
                assert.deepEqual(await visibleOrder(), beforeAnimation, 'cells keep their positions in flight');
                await wait('!document.querySelector(".bsort-traveling")', 'finishing pour animation ended');
                assert.deepEqual(await visibleOrder(), groupedOrder(result, true));
                await clickCell(b);
                assert.equal(await evaluate(`document.querySelector(${JSON.stringify(cellByIndex(b))}).getAttribute('aria-pressed')`), 'true');
                await clickCell(b);
                await tap('.bsort-footer button:first-child');
                assert.deepEqual(JSON.parse(await state()).value.board, layout);
                assert.deepEqual(await visibleOrder(), groupedOrder(layout, true));
                await chooseOrder('bottom', 'off');
                await clickCell(a);
                await clickCell(b);
                assert.deepEqual(await visibleOrder(), groupedOrder(result, false));
                assert.deepEqual(JSON.parse(await state()).value.board, result);
                break;
            }
            await clickCell(a);
            await clickCell(b);
            layout = result;
        }
        assert.equal((await visualSettings()).completedOrder, 'bottom');
        const orderedSave = await state();
        await chooseOrder('keep');
        assert.equal(await state(), orderedSave);
        assert.deepEqual(await visibleOrder(), modelOrder);
        for (const [a, b] of hardLevel.certificate.slice(nextMove)) { await clickCell(a); await clickCell(b); }
        assert.ok(await evaluate('document.querySelector(".bsort-grid").classList.contains("bsort-won")'));
        assert.equal(await moves(), hardLevel.certificate.length);
        await tap('.bsort-footer button:first-child');
        assert.ok(await evaluate('!document.querySelector(".bsort-grid").classList.contains("bsort-won")'));
        const other = await (await fetch(base + '/json/new?about:blank', { method: 'PUT' })).json();
        const second = await peer(other.webSocketDebuggerUrl);
        await second.call('Page.navigate', { url: origin + '/dev/' });
        await eventually(() => evaluate('document.querySelectorAll(".bsort-cell").length === 21', second), 'second tab');
        await evaluate('document.querySelector(".bsort-footer button:first-child").click()', second);
        await wait('document.querySelectorAll(".bsort-warning button").length === 2', 'cross-tab conflict');
        await tap('.bsort-warning button:first-child');
        assert.equal(await moves(), hardLevel.certificate.length - 2);
        await evaluate('document.querySelector(".bsort-footer button:first-child").click()', second);
        await wait('document.querySelectorAll(".bsort-warning button").length === 2', 'second conflict');
        await tap('.bsort-warning button:nth-child(2)');
        const persisted = await state();
        await tap('.bsort-footer button:first-child');
        assert.equal(await state(), persisted);
        assert.ok(await evaluate('document.querySelector(".bsort-warning").textContent.includes("без сохранения")'));
        // A loader without hooks can import the entry before adding host controls.
        await call('Page.navigate', { url: origin + '/dev/host-fixture' });
        await wait('location.pathname === "/dev/host-fixture" && !!document.body', 'hookless host document');
        await evaluate(`(async () => {
            await import('/index.js');
            setTimeout(() => {
                const settings = document.createElement('div');
                settings.id = 'extensions_settings2';
                document.body.append(settings);
            }, 100);
        })()`);
        await wait('!!document.querySelector("#extensions_settings2 #bsort-settings-launch")', 'entry bootstrap and alternate host');
        await evaluate(`(async () => {
            const module = await import('/index.js');
            await Promise.all([module.activate(), module.activate()]);
        })()`);
        assert.equal(await evaluate('document.querySelectorAll("#bsort-root, #bsort-settings-launch").length'), 2);
        await evaluate(`(async () => (await import('/index.js')).deactivate())()`);
        assert.equal(await evaluate('document.querySelectorAll("#bsort-root, #bsort-settings-launch").length'), 0);
        await evaluate(`(async () => {
            document.getElementById('extensions_settings2').remove();
            await (await import('/index.js')).activate();
        })()`);
        assert.ok(await evaluate('document.querySelector("#bsort-startup-error[role=alert]").textContent.includes("Extensions")'));
        assert.equal(external.length, 0, external.join('\n'));
        console.log('Browser checks: 5 viewports, 46/21 bottles and BS1 import, 15 SVG combinations, selected PNG with alpha, UI themes and host CSS, custom palette and markers, PNG resizing, save/reload, conflict, interrupted animation, rapid taps, Russian, win/undo, wrapped status without board movement, completed ordering and undo, legacy and UUID backgrounds, eviction, corrupt files and notification dismissal, hookless bootstrap and diagnostic, no external requests.');
    }
    assert.equal(errors.length, 0, errors.join('\n'));
} finally {
    browser?.forEach(socket => socket.close());
    chrome.kill();
    if (chrome.exitCode === null && chrome.signalCode === null) await once(chrome, 'exit').catch(() => {});
    if (server.listening) server.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
