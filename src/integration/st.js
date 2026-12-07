import { createGameView } from '../ui/game-view.js';
import { button, svg } from '../ui/dom.js';
import { translate } from '../ui/i18n.js';

// Keep host capability checks and DOM bindings in the adapter.
let view;
let activation;
let pendingHosts;
let fallback;
let diagnostic;
let launchers = [];
function locale() {
    try {
        return globalThis.SillyTavern?.getContext?.()?.getCurrentLocale?.() ?? navigator.language;
    } catch {
        return navigator.language;
    }
}
const id = {
    wand: 'extensionsMenu', wandButton: 'extensionsMenuButton',
    settings: 'extensions_settings', otherSettings: 'extensions_settings2', root: 'bsort-root',
};

function findHosts() {
    const wand = document.getElementById(id.wand);
    const settings = document.getElementById(id.settings) ?? document.getElementById(id.otherSettings);
    return wand || settings ? { wand, settings } : null;
}

function waitForHosts() {
    const hosts = findHosts();
    if (hosts) return Promise.resolve(hosts);
    return new Promise(resolve => {
        const observer = new MutationObserver(() => {
            const found = findHosts();
            if (found) finish(found);
        });
        const timer = setTimeout(() => finish(null), 3000);
        function finish(found) {
            observer.disconnect();
            clearTimeout(timer);
            pendingHosts = undefined;
            resolve(found);
        }
        pendingHosts = () => finish(null);
        observer.observe(document.documentElement, { childList: true, subtree: true });
    });
}

function fail(key, detail) {
    const message = 'Bottle Sort · ' + translate(locale(), key);
    console.error(message, detail ?? '');
    if (diagnostic) return;
    diagnostic = document.createElement('p');
    diagnostic.id = 'bsort-startup-error';
    diagnostic.setAttribute('role', 'alert');
    diagnostic.textContent = message;
    (findHosts()?.settings ?? document.body)?.prepend(diagnostic);
}

// ES modules are loaded even when the host ignores manifest hooks.
export function scheduleFallback() {
    if (view || activation || fallback !== undefined) return;
    fallback = setTimeout(() => {
        fallback = undefined;
        void activate();
    }, 0);
}

function launcher(name, fallback) {
    const control = button(translate(locale(), 'title'), () => view.open(control));
    control.id = name;
    control.className = fallback ? 'menu_button bsort-launcher' : 'list-group-item flex-container flexGap5 bsort-launcher';
    control.prepend(svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', width: 18, height: 18 }, [
        svg('path', { d: 'M9 3h6m-5 0v5l-4 4v7a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-7l-4-4V3M6 14h12',
            fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round' }),
    ]));
    return control;
}

export function activate() {
    clearTimeout(fallback);
    fallback = undefined;
    if (view || document.getElementById(id.root)) return;
    if (activation) return activation.ready;
    const job = { cancelled: false };
    job.ready = mount(job).catch(error => {
        if (!job.cancelled) fail('startupError', error);
    }).finally(() => { if (activation === job) activation = undefined; });
    activation = job;
    return job.ready;
}

async function mount(job) {
    if (typeof globalThis.MutationObserver !== 'function' ||
        typeof globalThis.AbortController !== 'function' || typeof globalThis.Worker !== 'function' ||
        typeof globalThis.matchMedia !== 'function' ||
        typeof document.createElement('dialog').showModal !== 'function') {
        fail('browserUnsupported');
        return;
    }
    const hosts = await waitForHosts();
    if (job.cancelled) return;
    if (!hosts) {
        fail('stLaunchersMissing');
        return;
    }
    const { wand, settings } = hosts;
    let handle;
    try {
        const { getCurrentUserHandle } = await import('/scripts/user.js');
        if (typeof getCurrentUserHandle === 'function') handle = getCurrentUserHandle();
    } catch {
        console.warn('[Bottle Sort] ST user handle is unavailable. Save scope is the browser origin.');
    }
    if (job.cancelled || document.getElementById(id.root)) return;
    diagnostic?.remove();
    diagnostic = undefined;
    view = createGameView({
        handle, locale,
        restoreFocus(trigger) {
            // ST closes the wand after the click bubbles to its own html handler.
            const focusTarget = trigger?.id === 'bsort-wand-launch'
                ? document.getElementById(id.wandButton) : trigger;
            focusTarget?.focus();
        },
    });
    if (wand) {
        const control = launcher('bsort-wand-launch', false);
        wand.append(control);
        launchers.push(control);
    }
    if (settings) {
        const control = launcher('bsort-settings-launch', true);
        settings.append(control);
        launchers.push(control);
    }
}

export async function deactivate() {
    clearTimeout(fallback);
    fallback = undefined;
    if (activation) {
        activation.cancelled = true;
        pendingHosts?.();
        await activation.ready;
    }
    view?.dispose();
    view = undefined;
    launchers.forEach(node => node.remove());
    launchers = [];
    diagnostic?.remove();
    diagnostic = undefined;
}
