import { svg } from './dom.js';
import { colorFor } from './palettes.js';

const forms = {
    square: { path: 'M34 14H56V29Q56 35 65 40Q74 45 74 53V120Q74 130 64 130H26Q16 130 16 120V53Q16 45 25 40Q34 35 34 29Z',
        inner: 'M37 17H53V30Q53 38 63 43Q71 48 71 54V119Q71 127 63 127H27Q19 127 19 119V54Q19 48 27 43Q37 38 37 30Z',
        rim: 30, top: 52, bottom: 127, width: 52, glint: 'M25 57V114Q25 120 31 121' },
    tall: { path: 'M36 14H54V43Q54 49 61 54Q68 59 68 70V111Q68 130 45 130Q22 130 22 111V70Q22 59 29 54Q36 49 36 43Z',
        inner: 'M39 17H51V43Q51 51 59 57Q65 62 65 70V111Q65 127 45 127Q25 127 25 111V70Q25 62 31 57Q39 51 39 43Z',
        rim: 32, top: 63, bottom: 127, width: 38, glint: 'M31 70V108Q31 116 36 119' },
    flask: { path: 'M36 14H54V41Q54 48 60 58L78 105Q88 130 66 130H24Q2 130 12 105L30 58Q36 48 36 41Z',
        inner: 'M39 17H51V41Q51 49 57 59L75 106Q83 127 66 127H24Q7 127 15 106L33 59Q39 49 39 41Z',
        rim: 32, top: 53, bottom: 127, width: 55, glint: 'M33 73L21 105Q16 118 24 120' },
};
let serial = 0;
const neckY = 13;
export const geometry = { width: 90, height: 142, mouthX: 45, mouthY: neckY };

function lineFor(form, fraction) {
    const progress = form === forms.flask
        ? (68 - Math.sqrt(68 ** 2 - fraction * (68 ** 2 - 18 ** 2))) / 50
        : fraction;
    return form.bottom - (form.bottom - form.top) * progress;
}

function stop(offset, color, opacity) {
    return svg('stop', { offset, 'stop-color': color, 'stop-opacity': opacity });
}

function material(defs, prefix, color, style) {
    const id = prefix + '-liquid';
    const gradient = svg('linearGradient', { id, x2: '0%', y2: '100%' });
    const materials = {
        pastel: [stop(0, color, 0.96), stop(1, color, 0.82)],
        gems: [stop(0, color, 0.91), stop('48%', color, 0.69), stop(1, color, 0.98)],
        neon: [stop(0, color, 1), stop('18%', color, 0.6), stop(1, color, 0.85)],
        watercolor: [stop(0, color, 0.52), stop('43%', color, 0.78), stop(1, color, 0.44)],
        petals: [stop(0, color, 0.17), stop(1, color, 0.28)],
    };
    gradient.append(...materials[style]);
    defs.append(gradient);
    return `url(#${id})`;
}

export function makePetal(color, id, index, x, y, scale = 1) {
    const silhouette = ['M0 4Q-7 -1 0 -7Q7 -1 0 4Z', 'M0 4C-8 -1 -3 -7 0 -4C4 -8 8 -1 0 4Z',
        'M0 4Q-7 0 -4 -6Q4 -6 0 4Z', 'M0 5Q-4 0 1 -7Q5 -3 0 5Z'][id % 4];
    return svg('path', { d: silhouette, fill: color, stroke: '#ffffff', 'stroke-width': 0.35,
        transform: `translate(${x} ${y}) rotate(${(id * 41 + index * 69) % 310 - 150}) scale(${scale})` });
}

export function bottle(b, capacity, visual, colorCount, { extra = [], complete = false } = {}) {
    const id = `bsort-svg-${++serial}`, form = forms[visual.shape];
    const art = svg('svg', { viewBox: '0 0 90 142', 'aria-hidden': 'true', class: 'bsort-bottle' });
    const defs = svg('defs');
    const glass = svg('linearGradient', { id: id + '-glass' }, [
        stop(0, '#d7faee', 0.46), stop('27%', '#c8e3f2', 0.12),
        stop('75%', '#4a7380', 0.24), stop(1, '#e1faf9', 0.46),
    ]);
    defs.append(glass, svg('clipPath', { id: id + '-body', clipPathUnits: 'userSpaceOnUse' },
        [svg('path', { d: form.inner })]));
    const container = svg('g', { 'clip-path': `url(#${id}-body)` });
    const liquid = svg('g');
    container.append(liquid);
    art.append(defs, svg('ellipse', { cx: 45, cy: 134, rx: form.width / 2, ry: 5, fill: '#020d10', opacity: .31 }),
        svg('path', { d: form.path, fill: `url(#${id}-glass)`, 'fill-opacity': visual.glass / 100,
            stroke: '#bfd4d9', 'stroke-opacity': .72, 'stroke-width': 1.6 }), container);

    const runs = [];
    b.concat(extra).forEach((color, i) => {
        const last = runs.at(-1);
        if (last?.color === color) last.end++;
        else runs.push({ color, i, end: i + 1 });
    });
    const levels = runs.map(({ color, i, end }) => {
        const prefix = id + '-l' + i, shade = colorFor(color, visual, colorCount);
        const area = svg('rect', { x: -40, width: 170 });
        defs.append(svg('clipPath', { id: prefix, clipPathUnits: 'userSpaceOnUse' }, [area]));
        const floor = lineFor(form, i / capacity), ceiling = lineFor(form, end / capacity);
        const height = floor - ceiling, y = floor - height / 2;
        const segment = svg('g', { 'clip-path': `url(#${prefix})` });
        const fill = svg('rect', { x: -40, width: 170, y: ceiling, height,
            fill: material(defs, prefix, shade, visual.style) });
        segment.append(fill);
        if (visual.style === 'neon') {
            segment.append(svg('path', { d: `M10 ${ceiling + height * .2}H80`,
                stroke: shade, 'stroke-width': height * .32, opacity: .7 }),
            svg('path', { d: `M23 ${ceiling + height * .31}H67`,
                stroke: '#eaffff', 'stroke-linecap': 'round', 'stroke-width': .65, opacity: .49 }));
        } else if (visual.style === 'watercolor') {
            for (let j = 0; j < 5; j++) segment.append(svg('ellipse', {
                cx: 18 + j * 13, cy: y + ((j * 7 + color) % 3 - 1) * height / 6,
                rx: 10 + (j + color) % 6, ry: height * .32, fill: shade, opacity: .16,
            }));
        } else if (visual.style === 'petals') {
            for (let layer = i; layer < end; layer++) {
                const bottom = lineFor(form, layer / capacity), upper = lineFor(form, (layer + 1) / capacity);
                const depth = bottom - upper;
                for (let j = 0; j < 4; j++) segment.append(makePetal(shade, color, j,
                    33 + j * 8 + (layer + j + color) % 3, (bottom + upper) / 2 + ((j + layer) % 3 - 1) * depth * .12,
                    Math.min(0.7, depth / 13)));
            }
        }
        const surface = svg('line', { x1: -40, x2: 130, stroke: visual.contrast ? '#162129' : '#f3ffff',
            'stroke-opacity': visual.style === 'neon' || visual.contrast ? .95 : .60,
            'stroke-width': visual.contrast ? 1.4 : 0.9 });
        liquid.append(segment, surface);
        if (visual.markers || visual.contrast) {
            const size = Math.min(9, height);
            segment.append(svg('rect', { x: 41 - size / 3, width: 8 + size / 1.5, y: y - size * .5,
                height: size, rx: 3, fill: '#102129', opacity: .91 }));
            const label = svg('text', { x: 45, y: y + size * .29, 'text-anchor': 'middle', fill: '#fff',
                'font-size': size * .82, 'font-family': 'system-ui, sans-serif', 'font-weight': 750 });
            label.textContent = color + 1;
            segment.append(label);
        }
        return { area, floor, surface, i, end, previous: -1 };
    });
    let previousAngle = 0;
    function update(amount = b.length, angle = 0) {
        if (angle !== previousAngle) {
            liquid.setAttribute('transform', `rotate(${-angle * .72} 45 98)`);
            previousAngle = angle;
        }
        levels.forEach(level => {
            const { area, floor, surface, i, end } = level;
            const fraction = Math.min(end - i, Math.max(0, amount - i));
            if (fraction === level.previous) return;
            level.previous = fraction;
            const layer = i + Math.floor(fraction);
            const first = lineFor(form, layer / capacity);
            const remainder = fraction % 1;
            const y = remainder ? first + (lineFor(form, (layer + 1) / capacity) - first) * remainder : first;
            area.setAttribute('y', y);
            area.setAttribute('height', floor - y);
            surface.setAttribute('y1', y);
            surface.setAttribute('y2', y);
            surface.setAttribute('visibility', fraction ? 'visible' : 'hidden');
        });
    }
    update();
    art.append(svg('path', { d: form.glint, stroke: '#f5ffff', 'stroke-width': 2, 'stroke-linecap': 'round',
        opacity: visual.shine / 135, fill: 'none' }),
    svg('rect', { x: form.rim, y: 10, width: 90 - 2 * form.rim, height: 8, rx: 3,
        fill: complete ? '#9edab8' : `url(#${id}-glass)`, stroke: '#d1e8e7', 'stroke-width': 1.25, 'stroke-opacity': .83 }));
    return { art, update };
}
