/* 基础工具：DOM 查询、数值、对话框、文件与图片加载 */
import { SVG_NS, HEX_RE, POLYGON_POINTS, TYPE_ICONS, imageCache } from './constants';
import type { ElementType, GradientStop } from './types';

export function $<T extends HTMLElement = HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) throw new Error('缺少 DOM 节点: #' + id);
    return el as T;
}
export function $opt<T extends HTMLElement = HTMLElement>(id: string): T | null {
    return document.getElementById(id) as T | null;
}
export function clamp(v: number, lo: number, hi: number): number { return Math.min(hi, Math.max(lo, v)); }
export function finite(v: unknown, d: number): number {
    if (v === '' || v === null || v === undefined) return d;
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
}
export const uid = (prefix: string): string => prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const deepCopy = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;
export const round1 = (v: number): number => Math.round(v * 10) / 10;
export const round2 = (v: number): number => Math.round(v * 100) / 100;
export const round3 = (v: number): number => Math.round(v * 1000) / 1000;
export function validColor(v: unknown, d: string): string { return typeof v === 'string' && HEX_RE.test(v) ? v : d; }
/** 渐变色标：最多 8 个，按位置排序；少于 2 个视为无效（调用方回退首尾色） */
export function normalizeStops(raw: unknown): GradientStop[] | null {
    if (!Array.isArray(raw)) return null;
    const out: GradientStop[] = [];
    raw.slice(0, 8).forEach(item => {
        if (!item || typeof item !== 'object') return;
        const o = item as Record<string, unknown>;
        const color = validColor(o.color, '');
        if (!color) return;
        const stop: GradientStop = { color, pos: clamp(round2(finite(o.pos, 0)), 0, 100) };
        if (o.alpha !== undefined && o.alpha !== null && o.alpha !== '') stop.alpha = clamp(finite(o.alpha, 1), 0, 1);
        out.push(stop);
    });
    if (out.length < 2) return null;
    out.sort((a, b) => a.pos - b.pos);
    return out;
}
export const cloneStops = (stops: GradientStop[]): GradientStop[] => stops.map(s => (
    s.alpha === undefined ? { color: s.color, pos: s.pos } : { color: s.color, pos: s.pos, alpha: finite(s.alpha, 1) }
));

export function iconEl(name: string, cls?: string): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#i-' + name);
    use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#i-' + name);
    svg.appendChild(use);
    return svg;
}
export function setIcon(button: HTMLElement | null, name: string): void {
    if (!button) return;
    button.textContent = '';
    button.appendChild(iconEl(name));
}
/** 多边形形状的 SVG 预览（用于工具栏、图层列表、素材网格） */
export function shapePreviewEl(type: string, cls?: string): SVGSVGElement | null {
    const pts = POLYGON_POINTS[type];
    if (!pts) return null;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('class', 'shape-preview' + (cls ? ' ' + cls : ''));
    svg.setAttribute('aria-hidden', 'true');
    const poly = document.createElementNS(SVG_NS, 'polygon');
    poly.setAttribute('points', pts.map(([x, y]) => `${x},${y}`).join(' '));
    svg.appendChild(poly);
    return svg;
}
/** 元素类型图标：多边形实时生成预览，其余类型使用 SVG 符号 */
export function elementIconEl(type: ElementType, cls?: string): SVGSVGElement {
    return shapePreviewEl(type, cls) || iconEl(TYPE_ICONS[type] || 'square', cls);
}

let toastTimer: number | undefined;
export function toast(message: string, kind?: string): void {
    const t = $('toast');
    t.textContent = message;
    t.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { t.className = 'toast'; }, 3600);
}

type DialogState =
    | { mode: 'confirm'; resolve: (v: boolean | null) => void }
    | { mode: 'prompt'; resolve: (v: string | null) => void };
type DialogRequest =
    | { mode: 'confirm'; text: string; options?: { title?: string }; resolve: (v: boolean | null) => void }
    | { mode: 'prompt'; text: string; defaultValue?: string; options?: { title?: string }; resolve: (v: string | null) => void };
let dialogState: DialogState | null = null;
/** 连续弹窗请求排队，避免 dialogState 被覆盖导致旧 Promise 悬空 */
const dialogQueue: DialogRequest[] = [];

function showNextDialog(): void {
    if (dialogState || !dialogQueue.length) return;
    const req = dialogQueue.shift()!;
    $('appDialogTitle').textContent = (req.options && req.options.title) || (req.mode === 'confirm' ? '请确认' : '请输入');
    $('appDialogText').textContent = req.text;
    if (req.mode === 'prompt') {
        const input = $<HTMLInputElement>('appDialogInput');
        input.style.display = 'block';
        input.value = req.defaultValue || '';
        $('appDialog').style.display = 'flex';
        input.focus(); input.select();
        dialogState = { mode: 'prompt', resolve: req.resolve };
    } else {
        $('appDialogInput').style.display = 'none';
        $('appDialog').style.display = 'flex';
        $('dialogOk').focus();
        dialogState = { mode: 'confirm', resolve: req.resolve };
    }
}

export function appConfirm(text: string, options?: { title?: string }): Promise<boolean | null> {
    return new Promise(resolve => {
        dialogQueue.push({ mode: 'confirm', text, options, resolve });
        showNextDialog();
    });
}
export function appPrompt(text: string, defaultValue?: string, options?: { title?: string }): Promise<string | null> {
    return new Promise(resolve => {
        dialogQueue.push({ mode: 'prompt', text, defaultValue, options, resolve });
        showNextDialog();
    });
}
export function dialogOk(): void {
    if (!dialogState) return;
    const s = dialogState; dialogState = null;
    $('appDialog').style.display = 'none';
    if (s.mode === 'prompt') s.resolve($<HTMLInputElement>('appDialogInput').value.trim() || null);
    else s.resolve(true);
    showNextDialog();
}
export function dialogCancel(): void {
    if (!dialogState) return;
    const s = dialogState; dialogState = null;
    $('appDialog').style.display = 'none';
    s.resolve(null);
    showNextDialog();
}
export function isDialogOpen(): boolean { return !!dialogState; }
/** 让画布点击 / 回车立即提交正在编辑的数值控件 */
export function commitActiveInput(): void {
    const a = document.activeElement as HTMLElement | null;
    if (!a || a === document.body || !a.matches('input, select, textarea')) return;
    if (a.closest('.modal')) return;
    a.blur();
}
export function visibleModalId(): string | null {
    if (dialogState) return 'appDialog';
    const open = Array.from(document.querySelectorAll<HTMLElement>('.modal')).filter(el => el.style.display === 'flex');
    if (!open.length) return null;
    // 叠加弹窗（如二维码工具上再弹出画布图片选择器）按实际层级取最上层，同级取 DOM 靠后者，保证 Esc 关闭的是最上层弹窗
    const zOf = (el: HTMLElement): number => typeof getComputedStyle === 'function' ? (parseFloat(getComputedStyle(el).zIndex) || 0) : 0;
    let top = open[0], topZ = zOf(top);
    for (let i = 1; i < open.length; i++) {
        const z = zOf(open[i]);
        if (z >= topZ) { top = open[i]; topZ = z; }
    }
    return top.id || null;
}

export function downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function readFileAsDataURL(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = () => reject(new Error('文件读取失败'));
        r.readAsDataURL(file);
    });
}
/** 纯函数：按实测文本宽度计算控件外宽，并收敛到最小/最大宽度 */
export function adaptiveControlWidth(textWidthPx: number, minPx: number, maxPx: number, extraPx: number): number {
    return Math.round(clamp((Number.isFinite(textWidthPx) ? textWidthPx : 0) + extraPx, minPx, maxPx));
}

let controlMeasureCanvas: HTMLCanvasElement | null = null;
function measureControlText(el: HTMLElement, text: string): number {
    const fallback = text.length * 6.2;
    if (typeof getComputedStyle !== 'function' || typeof document === 'undefined') return fallback;
    try {
        const cs = getComputedStyle(el);
        controlMeasureCanvas ||= document.createElement('canvas');
        const ctx = controlMeasureCanvas.getContext('2d');
        if (!ctx) return fallback;
        ctx.font = cs.font || `${cs.fontWeight || '400'} ${cs.fontSize || '11px'} ${cs.fontFamily || 'sans-serif'}`;
        return ctx.measureText(text || ' ').width;
    } catch { return fallback; }
}

/** 让数字输入框或下拉框随当前文本内容改变宽度（inline width 覆盖 CSS 固定宽度） */
export function fitAdaptiveControlWidth(el: HTMLElement | null, minPx: number, maxPx: number, extraPx: number): void {
    if (!el) return;
    let text = (el as HTMLInputElement).value || '';
    if (el.tagName === 'SELECT') {
        const select = el as HTMLSelectElement;
        const opts = Array.from(select.options || []);
        text = (opts.find(o => o.value === select.value) || opts[0])?.textContent || '预设尺寸';
    }
    el.style.width = adaptiveControlWidth(measureControlText(el, text), minPx, maxPx, extraPx) + 'px';
}

export function syncContextbarAdaptiveWidths(): void {
    fitAdaptiveControlWidth($opt('canvasW'), 58, 140, 28);
    fitAdaptiveControlWidth($opt('canvasH'), 58, 140, 28);
    fitAdaptiveControlWidth($opt('canvasPreset'), 116, 380, 44);
    fitAdaptiveControlWidth($opt('moveStep'), 48, 140, 28);
}

export function pickFile(accept?: string): Promise<File | null> {
    return new Promise(resolve => {
        const input = document.createElement('input');
        input.type = 'file'; input.accept = accept || '';
        input.style.display = 'none';
        document.body.appendChild(input);
        input.addEventListener('change', () => { resolve(input.files && input.files[0] || null); input.remove(); }, { once: true });
        input.click();
    });
}
export function loadImage(src: string): Promise<HTMLImageElement> {
    const cached = imageCache.get(src);
    if (cached) return Promise.resolve(cached);
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => { imageCache.set(src, img); resolve(img); };
        img.onerror = () => reject(new Error('图片解码失败'));
        img.src = src;
    });
}