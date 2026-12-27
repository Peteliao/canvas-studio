/* 吸管工具：应用内像素取色。取色期间画布仍可用滚轮缩放 / 空格平移，便于精确定位 */
import { state } from './state';
import { $opt, toast } from './utils';
import { clientToWorld } from './interaction';
import { useColor } from './swatches';
import { setBucketColor } from './bucket';
import { copyHexColor } from './copy-color';
import { setTool } from './tools';
import { loupeSourceRect, parseCssColorRgb, rgbaToHex, samplePixelHexOver, worldToSamplePixel } from './color-sample';
import type { Point } from './types';

/** 离屏取样画布上限：控制内存与渲染耗时，超大区域自动降采样（纯色区域仍然精确） */
const SAMPLE_PIXEL_BUDGET = 4 * 1000 * 1000;
const SAMPLE_MAX_SIDE = 4096;
/** 舞台底色兜底（--bg-stage 解析失败时） */
const STAGE_FALLBACK: [number, number, number] = [233, 236, 244];

let sampleCanvas: HTMLCanvasElement | null = null;
let sampleTarget: HTMLCanvasElement | null = null;
let sampleScale = 1;
/** 取样画布覆盖的世界矩形：画布内外都在取样范围内，画板外按舞台底色合成 */
let sampleRect = { x: 0, y: 0, w: 1, h: 1 };
let building: Promise<HTMLCanvasElement | null> | null = null;
let buildSeq = 0;
/** 构建期间又收到强制重建（视口移动/缩放）：当前构建完成后用最新视口补建一次 */
let dirtyRebuild = false;
let hoverSeq = 0;
let shownHex: string | null = null;

/** 放大镜直径（屏幕像素）与相对屏幕的放大倍率 */
const LOUPE_SIZE = 124;
const LOUPE_MAGNIFY = 8;

/** 释放取样缓存（切换工具时调用，避免长期占用大画布内存） */
export function releaseEyedropper(): void {
    invalidateEyedropperCache();
    sampleTarget = null;
    hideEyedropperHover();
}

export function invalidateEyedropperCache(): void {
    sampleCanvas = null;
    building = null;
    dirtyRebuild = false;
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

/** 可见工作区的世界矩形：画布内外都能取色（画板外按舞台底色合成）。
 *  外扩范围至少覆盖放大镜半径，避免低缩放/指针贴近视口边缘时镜面缺块。 */
function visibleWorldBounds(): { x: number; y: number; w: number; h: number } {
    const vp = $opt('viewport');
    const pad = Math.ceil((LOUPE_SIZE / 2 / LOUPE_MAGNIFY) / Math.max(0.05, state.zoom || 1)) + 6;
    if (!vp) {
        const cw = Math.max(1, state.model.canvas.w), ch = Math.max(1, state.model.canvas.h);
        return { x: -pad, y: -pad, w: cw + pad * 2, h: ch + pad * 2 };
    }
    const r = vp.getBoundingClientRect();
    const tl = clientToWorld(r.left, r.top), br = clientToWorld(r.right, r.bottom);
    return {
        x: tl.x - pad,
        y: tl.y - pad,
        w: Math.max(1, br.x - tl.x + pad * 2),
        h: Math.max(1, br.y - tl.y + pad * 2)
    };
}

/** 舞台底色（画板外看到的底色），用于合成透明像素与放大镜背景 */
function stageRgb(): [number, number, number] {
    const vp = $opt('viewport');
    if (!vp) return STAGE_FALLBACK;
    const raw = getComputedStyle(vp).backgroundColor;
    return parseCssColorRgb(raw) || STAGE_FALLBACK;
}

function insideSampleRect(world: Point): boolean {
    const r = sampleRect;
    return world.x >= r.x && world.y >= r.y && world.x <= r.x + r.w && world.y <= r.y + r.h;
}

function buildSampleCanvas(force = false): Promise<HTMLCanvasElement | null> {
    if (building) {
        // 正在构建时视口又移动/缩放（再次 force=true）：记下脏标记，完成后立即按最新视口补建
        if (force) dirtyRebuild = true;
        return building;
    }
    if (sampleCanvas && !force) return Promise.resolve(sampleCanvas);
    const runOnce = async (): Promise<HTMLCanvasElement | null> => {
        const bounds = visibleWorldBounds();
        const scale = sampleScaleFor(bounds.w, bounds.h);
        const cw = Math.max(1, Math.round(state.model.canvas.w));
        const ch = Math.max(1, Math.round(state.model.canvas.h));
        const seq = ++buildSeq;
        try {
            // 动态引入：导出渲染依赖面较广，避免与 interaction / render 形成静态循环依赖
            const { renderModelToCanvas } = await import('./exporter');
            if (!sampleTarget) sampleTarget = document.createElement('canvas');
            // 先以 willReadFrequently 建上下文：需要频繁逐像素读色
            sampleTarget.getContext('2d', { willReadFrequently: true });
            const c = await renderModelToCanvas(scale, {
                bounds,
                transparent: true,
                // 只铺画板范围的背景：画板外留透明，取色时再与舞台底色合成
                backgroundRect: { x: 0, y: 0, w: cw, h: ch },
                canvas: sampleTarget
            });
            // 构建期间缓存被失效（如撤销 / 重做）时，不回写过期画面
            if (seq !== buildSeq) return null;
            sampleCanvas = c;
            sampleScale = scale;
            sampleRect = bounds;
            return c;
        } catch {
            return null;
        }
    };
    let promise!: Promise<HTMLCanvasElement | null>;
    promise = (async () => {
        try {
            let c = await runOnce();
            while (dirtyRebuild) {
                dirtyRebuild = false;
                const next = await runOnce();
                if (next) c = next;
            }
            return c;
        } finally {
            if (building === promise) building = null;
        }
    })();
    building = promise;
    return promise;
}

/** 从离屏画布读取世界坐标处的颜色；取样范围外返回 null */
function readHex(c: HTMLCanvasElement, world: Point): string | null {
    const local = { x: world.x - sampleRect.x, y: world.y - sampleRect.y };
    const px = worldToSamplePixel(local, sampleScale, c.width, c.height);
    if (!px) return null;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    try {
        return samplePixelHexOver(ctx.getImageData(px.x, px.y, 1, 1).data, 1, 0, 0, stageRgb());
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

/* -------------------- 圆形放大镜（放大拾色预览） -------------------- */
/** 圆镜 + 下方色值标签的整体高度，用于贴近窗口边缘时翻转 */
const LOUPE_STACK_HEIGHT = 158;
let lastClient: { x: number; y: number } | null = null;

function hideLoupe(): void {
    const n = $opt('eyedropperLoupe');
    if (n) n.classList.remove('on');
}

/** 放大镜跟随指针：靠近窗口边缘时自动翻到另一侧 */
function placeLoupe(clientX: number, clientY: number): void {
    const n = $opt('eyedropperLoupe');
    if (!n) return;
    const gap = 20, pad = 8;
    let x = clientX + gap, y = clientY + gap;
    if (x + LOUPE_SIZE > window.innerWidth - pad) x = clientX - LOUPE_SIZE - gap;
    if (y + LOUPE_STACK_HEIGHT > window.innerHeight - pad) y = clientY - LOUPE_STACK_HEIGHT - gap;
    n.style.left = Math.round(Math.max(pad, x)) + 'px';
    n.style.top = Math.round(Math.max(pad, y)) + 'px';
    n.classList.add('on');
}

/** 绘制放大镜内容：指针周围约 8 倍放大的像素 + 十字准心 */
function drawLoupe(world: Point): void {
    const cvs = $opt<HTMLCanvasElement>('eyedropperLoupeCanvas');
    const src = sampleCanvas;
    if (!cvs || !src || !src.width || !src.height) { hideLoupe(); return; }
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const side = Math.round(LOUPE_SIZE * dpr);
    if (cvs.width !== side || cvs.height !== side) { cvs.width = side; cvs.height = side; }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    const local = { x: world.x - sampleRect.x, y: world.y - sampleRect.y };
    const rect = loupeSourceRect(local, sampleScale, state.zoom, LOUPE_SIZE, LOUPE_MAGNIFY);
    ctx.clearRect(0, 0, side, side);
    ctx.imageSmoothingEnabled = false;
    // 画板外区域用舞台底色打底，镜面与工作区观感一致
    const stage = stageRgb();
    ctx.fillStyle = rgbaToHex(stage[0], stage[1], stage[2]);
    ctx.fillRect(0, 0, side, side);
    ctx.drawImage(src, rect.x, rect.y, rect.size, rect.size, 0, 0, side, side);
    // 十字准心：白色描边 + 深色细线，任何底色上都能看清
    const mid = side / 2;
    const lines: [number, number, number, number][] = [
        [0, mid, side, mid], [mid, 0, mid, side]
    ];
    lines.forEach(([x1, y1, x2, y2]) => {
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = 3 * dpr;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.strokeStyle = 'rgba(16,22,40,.75)';
        ctx.lineWidth = 1 * dpr;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    });
    // 中心取样像素圈
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath(); ctx.arc(mid, mid, 6 * dpr, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(16,22,40,.8)';
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath(); ctx.arc(mid, mid, 6 * dpr, 0, Math.PI * 2); ctx.stroke();
}

function showHoverAt(clientX: number, clientY: number): void {
    const world = clientToWorld(clientX, clientY);
    placeLoupe(clientX, clientY);
    // 画布内外都能取色；平移 / 缩放任超出取样区域时重建一次
    if (sampleCanvas && insideSampleRect(world)) {
        applyTipHex(sampleCanvas, world);
        drawLoupe(world);
        return;
    }
    paintTip(null, true);
    hideLoupe();
    const seq = ++hoverSeq;
    void buildSampleCanvas(true).then(c => {
        if (seq !== hoverSeq || state.tool !== 'eyedropper') return;
        const src = (sampleCanvas && insideSampleRect(world)) ? sampleCanvas : c;
        if (!src) { hideEyedropperHover(); return; }
        applyTipHex(src, world);
        drawLoupe(world);
    });
}

/** 指针悬停：跟随显示像素色与放大镜（缩放后同样即时） */
export function updateEyedropperHover(e: MouseEvent | PointerEvent): void {
    lastClient = { x: e.clientX, y: e.clientY };
    showHoverAt(e.clientX, e.clientY);
}

/** 滚轮缩放后刷新：以指针为锚点缩放时该点世界坐标不变，重绘放大镜即可 */
export function refreshEyedropperHover(): void {
    if (!lastClient || state.tool !== 'eyedropper') return;
    showHoverAt(lastClient.x, lastClient.y);
}

export function hideEyedropperHover(): void {
    hideLoupe();
    lastClient = null;
    hoverSeq++;
    shownHex = null;
}

/** 点击取色：画布内外任意位置都可以取（画板外取到舞台底色）。
 *  优先复用当前取样范围内的 sampleCanvas，避免点击时强制重渲染造成卡顿。 */
export async function pickEyedropperAt(e: PointerEvent): Promise<void> {
    const world = clientToWorld(e.clientX, e.clientY);
    hideEyedropperHover();
    const c = (sampleCanvas && insideSampleRect(world))
        ? sampleCanvas
        : await buildSampleCanvas(true);
    const hex = c ? readHex(c, world) : null;
    if (!hex) {
        toast('该位置暂时无法取色，请重试', 'error');
        return;
    }
    useColor(hex);
    const slot = state.bucketSlot || 'fill';
    // 只写入当前激活色槽，保留另一侧用户预设的“无描边”或配色方案
    setBucketColor(slot, hex);
    const copied = await copyHexColor(hex);
    state.bucketFromEyedropper = true;
    setTool('bucket');
    toast(`已吸取 ${hex}（写入${slot === 'stroke' ? '描边' : '填充'}色槽）${copied ? '，色值已复制' : ''}；点物件上色，右键结束并返回选择工具`, 'success');
}
