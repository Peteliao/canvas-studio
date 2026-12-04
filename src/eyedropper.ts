/* 吸管工具：应用内像素取色。取色期间画布仍可用滚轮缩放 / 空格平移，便于精确定位 */
import { state } from './state';
import { $opt, toast } from './utils';
import { clientToWorld } from './interaction';
import { useColor } from './swatches';
import { setBucketColor } from './bucket';
import { copyHexColor } from './copy-color';
import { setTool } from './tools';
import { insideCanvasWorld, samplePixelHex, worldToSamplePixel } from './color-sample';
import type { Point } from './types';

/** 离屏取样画布上限：控制内存与渲染耗时，超大画布自动降采样（纯色区域仍然精确） */
const SAMPLE_PIXEL_BUDGET = 4 * 1000 * 1000;
const SAMPLE_MAX_SIDE = 4096;

let sampleCanvas: HTMLCanvasElement | null = null;
let sampleTarget: HTMLCanvasElement | null = null;
let sampleScale = 1;
let building: Promise<HTMLCanvasElement | null> | null = null;
let buildSeq = 0;
let hoverSeq = 0;
let shownHex: string | null = null;

/** 释放取样缓存（切换工具时调用，避免长期占用大画布内存） */
export function releaseEyedropper(): void {
    invalidateEyedropperCache();
    sampleTarget = null;
    hideEyedropperHover();
}

export function invalidateEyedropperCache(): void {
    sampleCanvas = null;
    building = null;
    buildSeq++;
    sampleScale = 1;
    hoverSeq++;
    shownHex = null;
}

/** 进入吸管模式时预热：先把当前画面渲染到离屏画布，悬停立刻能出颜色 */
export function warmEyedropper(): void {
    invalidateEyedropperCache();
    void buildSampleCanvas();
}

function sampleScaleFor(w: number, h: number): number {
    const area = Math.max(1, w * h);
    return Math.min(1, SAMPLE_MAX_SIDE / Math.max(1, w), SAMPLE_MAX_SIDE / Math.max(1, h),
        Math.sqrt(SAMPLE_PIXEL_BUDGET / area));
}

function buildSampleCanvas(force = false): Promise<HTMLCanvasElement | null> {
    if (building) return building;
    if (sampleCanvas && !force) return Promise.resolve(sampleCanvas);
    const cw = Math.max(1, Math.round(state.model.canvas.w));
    const ch = Math.max(1, Math.round(state.model.canvas.h));
    const scale = sampleScaleFor(cw, ch);
    const seq = ++buildSeq;
    building = (async () => {
        try {
            // 动态引入：导出渲染依赖面较广，避免与 interaction / render 形成静态循环依赖
            const { renderModelToCanvas } = await import('./exporter');
            if (!sampleTarget) sampleTarget = document.createElement('canvas');
            // 先以 willReadFrequently 建上下文：需要频繁逐像素读色
            sampleTarget.getContext('2d', { willReadFrequently: true });
            const c = await renderModelToCanvas(scale, {
                bounds: { x: 0, y: 0, w: cw, h: ch },
                transparent: false,
                canvas: sampleTarget
            });
            // 构建期间缓存被失效（如撤销 / 重做）时，不回写过期画面
            if (seq === buildSeq) {
                sampleCanvas = c;
                sampleScale = scale;
            }
            return c;
        } catch {
            return null;
        } finally {
            if (seq === buildSeq) building = null;
        }
    })();
    return building;
}

/** 从离屏画布读取世界坐标处的颜色；画布外或透明区域返回 null */
function readHex(c: HTMLCanvasElement, world: Point): string | null {
    const px = worldToSamplePixel(world, sampleScale, c.width, c.height);
    if (!px) return null;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    try {
        return samplePixelHex(ctx.getImageData(px.x, px.y, 1, 1).data, 1, 0, 0);
    } catch {
        return null;
    }
}

function paintTip(hex: string | null, pending = false): void {
    const chip = $opt('eyedropperHoverChip'), text = $opt('eyedropperHoverText');
    if (chip) {
        chip.style.background = hex || '';
        chip.classList.toggle('none', !hex);
    }
    if (text) text.textContent = pending ? '取色中…' : (hex || '透明区域');
}

function applyTipHex(c: HTMLCanvasElement, world: Point): void {
    const hex = readHex(c, world);
    if (hex && hex === shownHex) return;
    shownHex = hex;
    paintTip(hex);
}

/** 指针悬停：跟随显示当前像素色（缩放后同样即时） */
export function updateEyedropperHover(e: MouseEvent | PointerEvent): void {
    const tip = $opt('eyedropperHover');
    if (!tip) return;
    const world = clientToWorld(e.clientX, e.clientY);
    if (!insideCanvasWorld(world, state.model.canvas.w, state.model.canvas.h)) {
        hideEyedropperHover();
        return;
    }
    tip.classList.add('on');
    tip.style.left = (e.clientX + 16) + 'px';
    tip.style.top = (e.clientY + 16) + 'px';
    if (sampleCanvas) { applyTipHex(sampleCanvas, world); return; }
    paintTip(null, true);
    const seq = ++hoverSeq;
    void buildSampleCanvas().then(c => {
        if (seq !== hoverSeq || state.tool !== 'eyedropper') return;
        if (!c) { hideEyedropperHover(); return; }
        applyTipHex(c, world);
    });
}

export function hideEyedropperHover(): void {
    const tip = $opt('eyedropperHover');
    if (tip) tip.classList.remove('on');
    hoverSeq++;
    shownHex = null;
}

/** 画布点击取色：每次重新渲染取样画布，确保取到当前画面的颜色 */
export async function pickEyedropperAt(e: PointerEvent): Promise<void> {
    const world = clientToWorld(e.clientX, e.clientY);
    if (!insideCanvasWorld(world, state.model.canvas.w, state.model.canvas.h)) {
        toast('请在画布范围内取色', 'error');
        return;
    }
    hideEyedropperHover();
    const c = await buildSampleCanvas(true);
    const hex = c ? readHex(c, world) : null;
    if (!hex) {
        toast('该位置是透明区域，未吸取到颜色', 'error');
        return;
    }
    useColor(hex);
    const slot = state.bucketSlot || 'fill';
    // 与屏幕吸管保持一致：填充 / 描边色槽同步，线条等描边物件也能立刻涂上吸取色
    setBucketColor(slot === 'stroke' ? 'fill' : 'stroke', hex);
    setBucketColor(slot, hex);
    const copied = await copyHexColor(hex);
    setTool('bucket');
    toast(`已吸取 ${hex}${copied ? '，色值已复制' : ''}`, 'success');
}
