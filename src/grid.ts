import { state } from './state';
import { $, $opt } from './utils';
import { lengthToPx, pxToLength } from './constants';
import type { LengthUnit } from './types';

const THIN_MULTIPLES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

/**
 * 网格显示步长（世界坐标）：过密时按 gridSize 的整数倍（1× / 2× / 5× / 10×…）抽稀。
 * 因为始终是 gridSize 的整数倍，抽稀后的网格线仍严格落在画布网格坐标上。
 */
export function gridDisplayStep(gridSize: number, zoom: number): number {
    const base = Math.max(1, gridSize || 20);
    const z = Math.max(0.05, zoom || 1);
    const mult = THIN_MULTIPLES.find(m => base * m * z >= 12) || THIN_MULTIPLES[THIN_MULTIPLES.length - 1];
    return base * mult;
}

/**
 * 标尺主刻度步长（返回世界 px）：先按当前显示单位取漂亮的 1-2-5 序列（mm 如 10/20/50mm），
 * 再换算回像素绘制，让屏幕间距保持在 50–120px，刻度数字也不会出现 52.92mm 这类碎值。
 */
export function rulerTickStep(zoom: number, unit: LengthUnit = 'px'): number {
    const z = Math.max(0.05, zoom || 1);
    const targetUnit = Math.max(1e-6, pxToLength(80 / z, unit));
    const pow = Math.pow(10, Math.floor(Math.log10(targetUnit)));
    const candidates = [1, 2, 5, 10].map(m => m * pow);
    const screenOf = (u: number): number => lengthToPx(u, unit) * z;
    const fit = candidates.find(c => screenOf(c) >= 50 && screenOf(c) <= 120);
    const chosen = fit || candidates.reduce((a, b) => Math.abs(screenOf(a) - 80) < Math.abs(screenOf(b) - 80) ? a : b);
    return lengthToPx(chosen, unit);
}

export function updateGrid(): void {
    const g = $('gridOverlay');
    if (!g) return;
    const step = gridDisplayStep(state.settings.gridSize || 20, state.zoom);
    const size = step * state.zoom;
    g.style.backgroundSize = `${size}px ${size}px`;
    g.style.backgroundPosition = `${state.pan.x}px ${state.pan.y}px`;
}

export function drawRulers(): void {
    if (!state.settings.rulers || !$opt('rulerHCanvas')) return;
    const vp = $('viewport');
    const dpr = window.devicePixelRatio || 1;
    const z = state.zoom || 1;
    const unit = state.moveStepUnit || 'px';
    const major = rulerTickStep(z, unit);
    const minor = major / 5;
    const fmt = (v: number): string => unit === 'px' ? String(Math.round(v * 100) / 100) : String(Number(pxToLength(v, unit).toFixed(2)));
    const corner = $opt('rulerCorner');
    if (corner) { corner.textContent = unit; corner.title = `标尺单位：${unit}`; }
    const draw = (canvas: HTMLCanvasElement, horizontal: boolean) => {
        const len = horizontal ? vp.clientWidth : vp.clientHeight;
        const thick = 20;
        canvas.width = Math.max(1, Math.round((horizontal ? len : thick) * dpr));
        canvas.height = Math.max(1, Math.round((horizontal ? thick : len) * dpr));
        canvas.style.width = horizontal ? len + 'px' : thick + 'px';
        canvas.style.height = horizontal ? thick + 'px' : len + 'px';
        const c = canvas.getContext('2d');
        if (!c) return;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        const css = getComputedStyle(document.body);
        c.fillStyle = css.getPropertyValue('--bg-surface').trim() || '#fff';
        c.fillRect(0, 0, horizontal ? len : thick, horizontal ? thick : len);
        c.strokeStyle = css.getPropertyValue('--border-strong').trim() || '#ccc';
        c.fillStyle = css.getPropertyValue('--text-3').trim() || '#888';
        c.font = '9px sans-serif'; c.lineWidth = 1;
        const pan = horizontal ? state.pan.x : state.pan.y;
        // 屏幕坐标 ↔ 世界坐标：pos = w * z + pan
        const firstIdx = Math.floor((-pan / z) / minor) - 1;
        const count = Math.ceil(len / (minor * z)) + 3;
        for (let i = 0; i <= count; i++) {
            const idx = firstIdx + i;
            const wPos = idx * minor;
            const pos = wPos * z + pan;
            if (pos < -30 || pos > len + 5) continue;
            const isMajor = idx % 5 === 0;
            c.beginPath();
            if (horizontal) { c.moveTo(Math.round(pos) + .5, thick); c.lineTo(Math.round(pos) + .5, thick - (isMajor ? 9 : 4)); }
            else { c.moveTo(thick, Math.round(pos) + .5); c.lineTo(thick - (isMajor ? 9 : 4), Math.round(pos) + .5); }
            c.stroke();
            if (isMajor) {
                const label = fmt(wPos);
                if (horizontal) c.fillText(label, pos + 3, 9);
                else { c.save(); c.translate(9, pos - 3); c.rotate(-Math.PI / 2); c.fillText(label, 0, 0); c.restore(); }
            }
        }
    };
    draw($<HTMLCanvasElement>('rulerHCanvas'), true);
    draw($<HTMLCanvasElement>('rulerVCanvas'), false);
}
