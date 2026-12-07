export const fontOptions = {
    systemFont: 'system-ui, sans-serif',
    serifFont: 'Georgia, serif',
    roundedFont: '"Trebuchet MS", system-ui, sans-serif',
    monoFont: 'ui-monospace, monospace',
};

export const themes = {
    lagoon: { panel: '#16272c', buttonColor: '#20353b', accentColor: '#abdcc1', textColor: '#e7f0ee', borderColor: '#3b555a' },
    linen: { panel: '#f5ebe0', buttonColor: '#e5d7c7', accentColor: '#734934', textColor: '#342820', borderColor: '#9b7a64' },
    twilight: { panel: '#252039', buttonColor: '#3b3155', accentColor: '#dbc3f4', textColor: '#f0e9fa', borderColor: '#74638f' },
};
export const themeColors = Object.keys(themes.lagoon);
export const themeDefaults = Object.freeze({
    preset: 'lagoon', ...themes.lagoon, borderOpacity: 100, panelOpacity: 100, radius: 9, font: 'systemFont',
});
export const selectionEffects = ['lift', 'frame', 'highlight', 'glow'];
export const selectionDefaults = Object.freeze({
    enabled: true, lift: true, frame: true, highlight: true, glow: false,
    frameColor: '#e2fff0', frameOpacity: 70, highlightColor: '#365b54', highlightOpacity: 40,
    glowColor: '#9cecc9', glowOpacity: 65, selectionImageId: '',
});

export function paintOptions(host, { theme, selection }) {
    const inherited = {
        panel: 'var(--SmartThemeBlurTintColor, #16272c)',
        buttonColor: 'var(--SmartThemeChatTintColor, #20353b)',
        accentColor: 'var(--SmartThemeQuoteColor, #abdcc1)',
        textColor: 'var(--SmartThemeBodyColor, #e7f0ee)',
        borderColor: 'var(--SmartThemeBorderColor, #3b555a)',
    };
    const colors = theme.preset === 'inheritTheme' ? inherited : themes[theme.preset] ?? theme;
    const set = (key, value) => host.style.setProperty('--bsort-' + key, value);
    set('surface', theme.panelOpacity === 100 ? colors.panel : `color-mix(in srgb, ${colors.panel} ${theme.panelOpacity}%, transparent)`);
    set('button', colors.buttonColor);
    set('accent', colors.accentColor);
    const rgb = colors.accentColor.startsWith('#') ? /^#(..)(..)(..)$/.exec(colors.accentColor) : null;
    const luminance = rgb?.slice(1).map(hex => parseInt(hex, 16) / 255)
        .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
        .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
    set('accent-ink', luminance < .179 ? '#ffffff' : '#101414');
    set('ink', colors.textColor);
    set('muted', `color-mix(in srgb, ${colors.textColor} 76%, ${colors.panel})`);
    set('line', `color-mix(in srgb, ${colors.borderColor} ${theme.borderOpacity}%, transparent)`);
    set('radius', theme.radius + 'px');
    set('font', theme.preset === 'inheritTheme' && theme.font === 'systemFont'
        ? 'var(--mainFontFamily, system-ui, sans-serif)' : fontOptions[theme.font]);
    host.dataset.bsortSelection = String(selection.enabled);
    host.dataset.bsortLift = String(selection.lift);
    for (const effect of selectionEffects.slice(1)) {
        const opacity = selection.enabled && selection[effect] ? selection[effect + 'Opacity'] : 0;
        set(effect, `color-mix(in srgb, ${selection[effect + 'Color']} ${opacity}%, transparent)`);
    }
}
