import { bottle, geometry, makePetal } from './bottles.js';
import { svg } from './dom.js';
import { colorFor } from './palettes.js';

const durations = { off: 0, fast: 330, normal: 720, slow: 1300 };
export function duration(speed) {
    return speed === 'auto' ? (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : durations.normal) : durations[speed];
}
const clamp = n => Math.min(1, Math.max(0, n));
const ease = n => (1 - Math.cos(Math.PI * clamp(n))) / 2;
const lerp = (a, b, t) => a + (b - a) * t;

export function animatePour({ layer, source, target, from, to, move, capacity, visual, colors, ms, done }) {
    const sourceArt = source.querySelector('.bsort-bottle'), targetArt = target.querySelector('.bsort-bottle');
    const a = sourceArt.getBoundingClientRect(), b = targetArt.getBoundingClientRect();
    const scale = a.height / geometry.height;
    const targetX = (b.left + b.right) / 2;
    const targetY = b.top + geometry.mouthY * b.height / geometry.height;
    const direction = a.left < b.left ? 1 : -1;
    const streamColor = colorFor(move.color, visual, colors);
    const targetLiquid = bottle(to, capacity, visual, colors, { extra: Array(move.count).fill(move.color) });
    const traveling = bottle(from, capacity, visual, colors);
    const art = traveling.art;
    art.classList.add('bsort-traveling');
    Object.assign(art.style, {
        width: `${a.width}px`, height: `${a.height}px`,
        transform: `translate3d(${a.left}px,${a.top}px,0)`,
    });
    const stream = svg('svg', { class: 'bsort-stream', 'aria-hidden': 'true' });
    const jet = svg('path', { stroke: streamColor, fill: 'none', 'stroke-width': 3.5, 'stroke-linecap': 'round' });
    const petals = visual.style === 'petals' ? Array.from({ length: 3 }, (_, i) =>
        makePetal(streamColor, move.color, i, 0, 0)) : [];
    stream.append(jet, ...petals);
    targetArt.replaceWith(targetLiquid.art);
    sourceArt.style.visibility = 'hidden';
    layer.append(stream, art);

    let frame, ended = false;
    const started = performance.now();
    function finish() {
        if (ended) return;
        ended = true;
        cancelAnimationFrame(frame);
        art.remove();
        stream.remove();
        sourceArt.style.visibility = '';
        targetLiquid.art.replaceWith(targetArt);
        done();
    }
    function render(now) {
        try {
            if (!layer.isConnected || !source.isConnected || !target.isConnected) return finish();
            const t = clamp((now - started) / ms);
            const approach = ease(t < .30 ? t / .30 : (1 - t) / .24);
            const progress = ease((t - .30) / .46);
            const angle = direction * 73 * approach;
            const pivotY = a.height * .69;
            const displacement = geometry.mouthY * scale - pivotY;
            const rad = angle * Math.PI / 180;
            const mouthDx = -Math.sin(rad) * displacement;
            const mouthDy = pivotY + Math.cos(rad) * displacement;
            const x = lerp(a.left, targetX - direction * 4 - a.width / 2 - mouthDx, approach);
            const desiredY = Math.max(12, targetY - Math.max(16, 33 * scale));
            const y = lerp(a.top, desiredY - mouthDy, approach);
            art.style.transformOrigin = `50% ${pivotY}px`;
            art.style.transform = `translate3d(${x}px,${y}px,0) rotate(${angle}deg)`;
            traveling.update(from.length - move.count * progress, angle);
            targetLiquid.update(to.length + move.count * progress);
            const flowing = t > .30 && t < .76;
            stream.style.visibility = flowing ? 'visible' : 'hidden';
            if (flowing) {
                const px = x + a.width / 2 + mouthDx, py = y + mouthDy;
                const endY = targetY + Math.max(9, b.height * .22);
                jet.setAttribute('d', `M${px} ${py} Q${targetX} ${py + 4} ${targetX} ${endY}`);
                petals.forEach((petal, i) => {
                    const p = (t * 6 + i / 3) % 1;
                    petal.setAttribute('transform', `translate(${lerp(px, targetX, p)} ${lerp(py, endY, p)}) rotate(${p * 180 + i * 30}) scale(.55)`);
                });
            }
            if (t >= 1) return finish();
            frame = requestAnimationFrame(render);
        } catch {
            finish();
        }
    }
    frame = requestAnimationFrame(render);
    return finish;
}
