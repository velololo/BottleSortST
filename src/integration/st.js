import { createGameView } from '../ui/game-view.js';
import { button, svg } from '../ui/dom.js';
import { translate } from '../ui/i18n.js';

// ST 1.19.0–1.19.1: manifest activate/disable hooks and getContext().getCurrentLocale.
// ST has no public wand-registration function in these tags; keep DOM bindings here.
let view;
let activation;
let launchers = [];
const locale = () => globalThis.SillyTavern?.getContext?.()?.getCurrentLocale?.() ?? navigator.language;
const id = {
    wand: 'extensionsMenu', wandButton: 'extensionsMenuButton',
    settings: 'extensions_settings', root: 'bsort-root',
};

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
    if (view) return;
    if (activation) return activation;
    activation = mount().finally(() => { activation = null; });
    return activation;
}

async function mount() {
    if (view || document.getElementById(id.root)) return;
    const wand = document.getElementById(id.wand);
    const settings = document.getElementById(id.settings);
    if (!wand) console.warn('[Bottle Sort] Extensions wand menu is unavailable. Use the launcher in Extensions settings.');
    if (!wand && !settings) {
        console.warn('[Bottle Sort] Extensions settings container is unavailable.');
        return;
    }
    let handle;
    try {
        const { getCurrentUserHandle } = await import('/scripts/user.js');
        handle = getCurrentUserHandle();
    } catch {
        console.warn('[Bottle Sort] ST user handle is unavailable. Save scope is the browser origin.');
    }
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
    if (activation) await activation;
    view?.dispose();
    view = undefined;
    launchers.forEach(node => node.remove());
    launchers = [];
}
