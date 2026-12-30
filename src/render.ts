/* DOM 渲染层：模型 → 画布节点 */
import { SVG_NS, STROKE_SVG_TYPES, formatLengthDisplay, findCanvasPresetBySize, canvasPresetValue } from './constants';
import type { CanvasElement, LineSpec, StrokeGradient, TextLine, TextRun, TextStyle, TextSizeMode } from './types';
import { curveNodeIndices } from './curve-node-selection';
import { state, nodeMap } from './state';
import { $, $opt, iconEl, round2, syncContextbarAdaptiveWidths } from './utils';
import { getEl, sortedElements, curveFillOn, curveStrokeOn, curvePathD, lineDashArray, curveNodeHasIn, curveNodeHasOut, expandAtomicUnits } from './model';
import { fillToCSS, shapeFilter, strokeOverlayMarkup, strokeDefMarkup, wavyDataURI, lineHeightFor, gradientToFill, lineDashMask, lineDotMask, wavyGradientDataURI } from './style';
import { capShaftInset, curveCapsMarkup, lineCapPaint, lineCapsMarkup } from './linecaps';
import { fillDefs } from './vector-export';
import { autoTextCap, textInkPadding, textLineBaseline, textLineHeight, normalizeRunText, textRunWidth } from './text-baseline';
import { fontForRun, layoutText, textStrokeLayers } from './exporter';
import { finishTextEdit } from './richtext';
import { scheduleCommit } from './history';
import { renderPenDraft } from './interaction';
import { refreshStudioPanels, onViewChanged } from './tools';
import { shapeClipPath } from './shapes';
import { scheduleAlignHighlight } from './alignguide';
import { refreshRotateMarks } from './rotatemarks';
import { svgAssetURL } from './svg-edit';
import { drawTransparencyGuides, transparencyMaskCSS, supportsTransparency, hasLightArcMask, lightArcMaskCSS } from './transparency';
import { clipMaskIdSet, clipMaskOf, clipPathD, clipPointsForTarget } from './clip-mask';
import { fitBackgroundSize, imageFitOf } from './image-fit';
import { getAABB, selectionAABB } from './geometry';
import { pickChromeRepresentative } from './selection-chrome-core';
import { lightBlurPx } from './light-blur';
import { computeTableLayout, tableDashArray } from './table-core';
import type { TableCellRect, TableLayout, TableDiagRegion } from './table-core';
import { dimensionSvgMarkup } from './dimension-render';

export function buildNode(el: CanvasElement): HTMLDivElement {
    const d = document.createElement('div');
    d.className = 'canvas-element' + (el.type === 'text' ? ' text-element' : '') + (el.type === 'line' ? ' line-element' : '');
    d.dataset.id = el.id;

    // 内容层包一层，剪切蒙版作用于该层，选框与手柄不受影响
    const inner = document.createElement('div');
    inner.className = 'clip-inner';
    d.appendChild(inner);

    const shape = document.createElement('div');
    shape.className = 'shape-layer';
    inner.appendChild(shape);

    if (STROKE_SVG_TYPES.includes(el.type)) {
        const ov = document.createElementNS(SVG_NS, 'svg');
        ov.setAttribute('class', 'stroke-overlay');
        ov.setAttribute('aria-hidden', 'true');
        inner.appendChild(ov);
    }
    if (el.type === 'line' || el.type === 'curve') {
        const caps = document.createElementNS(SVG_NS, 'svg');
        caps.setAttribute('class', 'line-caps');
        caps.setAttribute('aria-hidden', 'true');
        inner.appendChild(caps);
    }
    if (el.type === 'curve') {
        const cv = document.createElementNS(SVG_NS, 'svg');
        cv.setAttribute('class', 'curve-svg');
        cv.setAttribute('aria-hidden', 'true');
        const defs = document.createElementNS(SVG_NS, 'defs');
        cv.appendChild(defs);
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('class', 'curve-path');
        path.setAttribute('fill', 'none');
        cv.appendChild(path);
        inner.appendChild(cv);
        const guides = document.createElementNS(SVG_NS, 'svg');
        guides.setAttribute('class', 'curve-guides');
        guides.setAttribute('aria-hidden', 'true');
        d.appendChild(guides);
        const holder = document.createElement('div');
        holder.className = 'curve-nodes';
        d.appendChild(holder);
    }
    if (el.type === 'text') {
        const t = document.createElement('div');
        t.className = 'text-content';
        inner.appendChild(t);
        const sc = document.createElement('canvas');
        sc.className = 'text-stroke-canvas';
        sc.setAttribute('aria-hidden', 'true');
        inner.appendChild(sc);
    }
    if (el.type === 'table') {
        const tl = document.createElement('div');
        tl.className = 'table-layer';
        inner.appendChild(tl);
    }
    if (el.type === 'dimension') {
        const ds = document.createElementNS(SVG_NS, 'svg');
        ds.setAttribute('class', 'dimension-svg');
        ds.setAttribute('aria-hidden', 'true');
        inner.appendChild(ds);
    }
    ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'].forEach(dir => {
        const r = document.createElement('div');
        r.className = 'resizer resizer-' + dir;
        r.dataset.dir = dir;
        r.title = '拖动缩放；按住 Ctrl / ⌘ 拖动：以该点锚定移动并吸附特征点';
        d.appendChild(r);
    });
    // 四边命中条：沿选中框边线拖动即可缩放，复用与手柄相同的 data-dir 交互链
    ['n', 's', 'e', 'w'].forEach(dir => {
        const r = document.createElement('div');
        r.className = 'resizer resizer-edge resizer-edge-' + dir;
        r.dataset.dir = dir;
        r.title = '拖动边框缩放；按住 Ctrl / ⌘ 拖动：以该边中点锚定移动并吸附特征点';
        d.appendChild(r);
    });
    const rotLine = document.createElement('div'); rotLine.className = 'rotator-line'; d.appendChild(rotLine);
    const rot = document.createElement('div'); rot.className = 'rotator'; rot.title = '拖拽旋转（Shift 吸附 15°）；悬停显示旋转中心'; rot.setAttribute('role', 'button'); rot.setAttribute('aria-label', '拖拽旋转；悬停显示旋转中心'); d.appendChild(rot);
    const pivot = document.createElement('div'); pivot.className = 'pivot-handle'; pivot.title = '旋转中心：拖拽移动，双击复位'; pivot.setAttribute('role', 'button'); pivot.setAttribute('aria-label', '旋转中心：拖拽移动，双击复位'); d.appendChild(pivot);
    const linkBadge = document.createElement('span'); linkBadge.className = 'link-badge'; linkBadge.title = '关联副本：样式与尺寸同步'; linkBadge.appendChild(iconEl('link')); d.appendChild(linkBadge);
    // 枢轴手柄默认隐藏，避免盖住内容/拦截双击；悬停旋转柄或旋转时才浮现
    // 指针离开后延迟收起，留出从旋转柄移向准星的操作时间；悬停期间保持可见
    const showPeek = (): void => { clearTimeout(d._peekTimer); if (!el.locked) d.classList.add('pivot-peek'); };
    d._hidePeekLater = () => {
        clearTimeout(d._peekTimer);
        d._peekTimer = window.setTimeout(() => {
            const it = state.interaction;
            if ((it && (it.kind === 'pivot' || it.kind === 'rotate')) || d.matches(':hover')) return;
            d.classList.remove('pivot-peek');
        }, 1200);
    };
    rot.addEventListener('pointerenter', showPeek);
    pivot.addEventListener('pointerenter', showPeek);
    d.addEventListener('pointerenter', () => clearTimeout(d._peekTimer));
    d.addEventListener('pointerleave', d._hidePeekLater);
    const badge = document.createElement('span');
    badge.className = 'lock-badge';
    badge.appendChild(iconEl('lock'));
    badge.title = '点击解除锁定';
    badge.setAttribute('role', 'button');
    badge.setAttribute('aria-label', '点击解除锁定');
    badge.tabIndex = 0;
    badge.dataset.act = 'unlockOne';
    badge.dataset.arg = el.id;
    badge.addEventListener('pointerdown', e => e.stopPropagation());
    badge.addEventListener('dblclick', e => e.stopPropagation());
    d.appendChild(badge);

    syncNode(el, d);
    return d;
}
/** 仅同步文字容器级样式（字号 / 字体 / 行高 / 字间距 / 对齐 / 填充），不重建内部段落与 run 节点 */
export function applyTextContainerStyle(container: HTMLElement, el: CanvasElement): void {
    container.classList.toggle('has-italic', el.text!.runs.some(r => r.italic && r.text));
    const t = el.text!;
    container.style.fontSize = t.fontSize + 'px';
    container.style.fontFamily = t.fontFamily;
    container.style.fontWeight = String(t.fontWeight);
    container.style.lineHeight = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing) + 'px';
    container.style.letterSpacing = t.letterSpacing + 'px';
    container.style.textAlign = t.align;
    container.style.textIndent = t.indent > 0 ? t.indent + 'px' : '0';
    // 渐变填充：CSS 渐变裁剪到字形（background-clip:text），逐字 run 颜色仍可覆盖
    container.style.background = '';
    container.style.webkitBackgroundClip = '';
    container.style.backgroundClip = '';
    container.style.webkitTextFillColor = '';
    if (el.fill.enabled && el.fill.mode !== 'solid') {
        container.style.background = fillToCSS(el.fill);
        container.style.webkitBackgroundClip = 'text';
        container.style.backgroundClip = 'text';
        container.style.color = 'transparent';
        container.style.webkitTextFillColor = 'transparent';
    } else {
        container.style.color = el.fill.enabled ? el.fill.color : 'transparent';
    }
    // 同步段落级 paddingTop：首段取墨迹留白，其余段取段间距；避免编辑态回车克隆首段 padding 或改段距不刷新
    const ink = textInkFit(el);
    const paras = Array.from(container.children)
        .filter(n => /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|PRE)$/.test(n.tagName)) as HTMLElement[];
    paras.forEach((p, i) => {
        p.style.paddingTop = i === 0
            ? (ink.padTop > 0 ? ink.padTop + 'px' : '')
            : (t.paraSpacing > 0 ? t.paraSpacing + 'px' : '');
    });
}

export function renderRuns(container: HTMLElement, el: CanvasElement): void {
    container.textContent = '';
    applyTextContainerStyle(container, el);
    const t = el.text!;
    let para: HTMLElement = document.createElement('div');
    para.className = 'text-para';
    // 行高小于字体盒时升部/降部会越出行框：整段下移，避免被选框与 overflow 裁切
    const ink = textInkFit(el);
    if (ink.padTop > 0) para.style.paddingTop = ink.padTop + 'px';
    container.appendChild(para);
    const newPara = (): void => {
        para = document.createElement('div');
        para.className = 'text-para';
        if (t.paraSpacing > 0) para.style.paddingTop = t.paraSpacing + 'px';
        container.appendChild(para);
    };
    t.runs.forEach((run, ri) => {
        const isLast = ri === t.runs.length - 1;
        normalizeRunText(run.text, isLast).split('\n').forEach((part, pi) => {
            if (pi > 0) newPara();
            if (!part) return;
            const span = document.createElement('span');
            span.textContent = part;
            if (run.bold) { span.style.fontWeight = '700'; span.dataset.b = '1'; }
            if (run.italic) { span.style.fontStyle = 'italic'; span.dataset.i = '1'; }
            if (run.underline) { span.style.textDecoration = 'underline'; span.dataset.u = '1'; }
            if (run.color) { span.style.color = run.color; span.dataset.color = run.color; }
            para.appendChild(span);
        });
    });
    // 空段落需要占位 <br> 撑出行高（末尾段落的 br 会被 parseRuns 视为占位符）
    container.querySelectorAll<HTMLElement>('.text-para').forEach(p => {
        if (!p.childNodes.length) p.appendChild(document.createElement('br'));
    });
}
/* 离屏 DOM 测量：与编辑器 HTML 排版完全一致的宽高 */
let textMeasurer: HTMLDivElement | null = null;
export function measureTextDom(el: CanvasElement, maxW: number | null): { w: number; h: number } {
    if (!textMeasurer) {
        textMeasurer = document.createElement('div');
        textMeasurer.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;';
        document.body.appendChild(textMeasurer);
    }
    renderRuns(textMeasurer, el);
    textMeasurer.style.width = maxW == null ? 'max-content' : maxW + 'px';
    textMeasurer.style.whiteSpace = maxW == null ? 'pre' : 'pre-wrap';
    textMeasurer.style.wordBreak = 'break-word';
    return { w: textMeasurer.scrollWidth, h: textMeasurer.scrollHeight };
}
let textMeasureCanvas: HTMLCanvasElement | null = null;
export function textMeasureCtx(): CanvasRenderingContext2D {
    if (!textMeasureCanvas) textMeasureCanvas = document.createElement('canvas');
    const ctx = textMeasureCanvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 2D 上下文');
    return ctx;
}
export function canvasTextWidth(ctx: CanvasRenderingContext2D, t: TextStyle, run: TextRun, text: string): number {
    ctx.font = fontForRun(run, t);
    // 字间距只加在字符之间，末字右侧不再多算 1× letterSpacing
    return textRunWidth(ch => ctx.measureText(ch).width, t.letterSpacing, text);
}
/** 字体盒上升/下降部（优先 fontBoundingBox，回退 actual 与经验比例） */
function fontBoxMetrics(ctx: CanvasRenderingContext2D, font: string, fontSize: number): { ascent: number; descent: number } {
    ctx.font = font;
    const m = ctx.measureText('中文Hg');
    return {
        ascent: m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || fontSize * 0.85,
        descent: m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || fontSize * 0.15
    };
}
export interface TextInkFit { padTop: number; padBottom: number; }
/** 自动文本框的墨迹留白：CSS 半行距基线 + 首/末行字形实际墨迹，
 *  防止行高小于字体盒时降部（g/y）或极小行高时升部越出选框被裁切 */
export function textInkFit(el: CanvasElement, lines?: TextLine[]): TextInkFit {
    const t = el.text!;
    if (!t || el.legacyTextLayoutPreserved) return { padTop: 0, padBottom: 0 };
    const ctx = textMeasureCtx();
    const lh = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing);
    const fonts = new Set<string>([`${t.fontWeight} ${t.fontSize}px ${t.fontFamily}`]);
    t.runs.forEach(run => { if (run.text) fonts.add(fontForRun(run, t)); });
    let baseline = 0;
    fonts.forEach(font => {
        const { ascent, descent } = fontBoxMetrics(ctx, font, t.fontSize);
        baseline = Math.max(baseline, textLineBaseline(t.fontSize, t.lineHeight + t.lineSpacing / Math.max(1, t.fontSize), ascent, descent));
    });
    const rowLines = lines || layoutText(el, t.sizeMode === 'autoWH' ? 1e9 : Math.max(1, el.w),
        (run, text) => canvasTextWidth(ctx, t, run, text));
    const inkExtent = (line: TextLine | undefined, side: 'ascent' | 'descent'): number => {
        let ink = 0;
        (line || []).forEach(tok => {
            if (!tok.text.trim()) return;
            ctx.font = fontForRun(tok.run, t);
            const m = ctx.measureText(tok.text);
            ink = Math.max(ink, side === 'ascent' ? (m.actualBoundingBoxAscent || 0) : (m.actualBoundingBoxDescent || 0));
            if (side === 'descent' && tok.run.underline) ink = Math.max(ink, t.fontSize * 0.14 + Math.max(1, t.fontSize / 16));
        });
        return ink;
    };
    const pad = textInkPadding(lh, baseline,
        inkExtent(rowLines[0], 'ascent'), inkExtent(rowLines[rowLines.length - 1], 'descent'));
    return { padTop: pad.top, padBottom: pad.bottom };
}
/** 斜体字形右伸超出 advance width 的部分，按最大字号限制上限 */
function italicRightOverhang(t: TextStyle): number {
    const ctx = textMeasureCtx();
    let over = 0;
    t.runs.forEach(run => {
        if (!run.italic || !run.text) return;
        ctx.font = fontForRun(run, t);
        const m = ctx.measureText(run.text);
        const right = typeof m.actualBoundingBoxRight === 'number' ? m.actualBoundingBoxRight : m.width;
        over = Math.max(over, Math.max(0, right - m.width));
    });
    return Math.min(t.fontSize * 0.25, over);
}
/** 编辑态末尾的空段落数量：末尾按 Enter 产生的空行不在模型 run 文本里，需要额外计入高度 */
function editorTrailingEmptyLines(el: CanvasElement): number {
    if (!state.isTextEditing || state.editingId !== el.id) return 0;
    const tc = nodeMap.get(el.id)?.querySelector<HTMLElement>('.text-content');
    if (!tc) return 0;
    const blocks = Array.from(tc.children).filter(n => /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|PRE)$/.test(n.tagName)) as HTMLElement[];
    const units: HTMLElement[] = blocks.length ? blocks : [tc];
    let empties = 0;
    for (let i = units.length - 1; i >= 0; i--) {
        if ((units[i].textContent || '').replace(/\u200B/g, '').trim() === '') empties++;
        else break;
    }
    // 全部为空时第一段是基准行，其余空段才是额外换行
    return empties === units.length ? Math.max(0, empties - 1) : empties;
}

/** autoWH 因超宽被自动降级为 autoH 的元素：记录原始意愿，内容缩回宽度上限内时自动恢复 */
const autoWHWish = new WeakSet<CanvasElement>();
export function forgetAutoWHWish(el: CanvasElement): void {
    autoWHWish.delete(el);
}

/**
 * 自动尺寸：取 DOM 与导出排版两者较大值，保证编辑器和导出都不裁切。
 * shrinkFixed=true 仅在编辑文字时收回固定框的多余高度，避免删减内容后留下大空框。
 */
export function applyAutoSize(el: CanvasElement, shrinkFixed = false): void {
    const t = el.text!;
    let mode: TextSizeMode = t.sizeMode || 'fixed';
    const lh = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing);
    const ctx = textMeasureCtx();
    const extraLines = editorTrailingEmptyLines(el);
    const measureLines = (maxW: number): TextLine[] => layoutText(el, maxW, (run, text) => canvasTextWidth(ctx, t, run, text));
    const autoWHWidthOf = (lines: TextLine[]): number => {
        const canvasW = lines.reduce((m, ln) => {
            // 行宽 = 各 token 宽度之和 + 相邻 token 之间的字间距（末 token 右侧不计）
            const total = ln.reduce((a, tok) => a + tok.w, 0) + Math.max(0, ln.length - 1) * t.letterSpacing;
            return Math.max(m, total + (ln.paraStart ? t.indent : 0));
        }, 0);
        // 自动宽高以导出排版宽度为准，避免回退字体 / DOM 未加载字体时把宽度测大
        return round2(Math.max(20, canvasW) + italicRightOverhang(t));
    };
    if (mode === 'fixed') autoWHWish.delete(el);
    if (mode === 'autoH' && autoWHWish.has(el)) {
        // 曾因超宽自动降级：内容删减后重新探测宽度，缩回上限内则恢复 autoWH
        const cap = autoTextCap(state.model.canvas.w);
        const probeW = autoWHWidthOf(measureLines(1e9));
        if (probeW <= cap) {
            t.sizeMode = 'autoWH';
            mode = 'autoWH';
            autoWHWish.delete(el);
        }
    }
    if (mode === 'autoWH') {
        const lines = measureLines(1e9);
        const nw = autoWHWidthOf(lines);
        const cap = autoTextCap(state.model.canvas.w);
        if (nw > cap) {
            // 长文本：不再无限横向撑开，切换到定宽 + 自动高度并换行，记住原始 autoWH 意愿
            autoWHWish.add(el);
            t.sizeMode = 'autoH';
            mode = 'autoH';
            if (t.align === 'center' || t.align === 'right') {
                el.x = round2(el.x + (t.align === 'center' ? (el.w - cap) / 2 : el.w - cap));
            }
            el.w = cap;
        } else {
            const paraBreaks = lines.reduce((n, ln, i) => n + (i > 0 && ln.paraStart ? 1 : 0), 0);
            const ink = textInkFit(el, lines);
            const needH = round2(Math.max(lh, (lines.length + extraLines) * lh + paraBreaks * t.paraSpacing) + ink.padTop + ink.padBottom);
            // 居中/右对齐时以对侧为锚补偿 x，自动紧贴不移动文字视觉位置
            if (nw !== el.w && (t.align === 'center' || t.align === 'right')) {
                el.x = round2(el.x + (t.align === 'center' ? (el.w - nw) / 2 : el.w - nw));
            }
            el.w = nw;
            el.h = needH;
            return;
        }
    }
    // 固定宽度下内容超出时增高；编辑文字时允许收回，避免删减内容后留下大空框
    const maxW = Math.max(1, el.w);
    const lines = measureLines(maxW);
    const paraBreaks = lines.reduce((n, ln, i) => n + (i > 0 && ln.paraStart ? 1 : 0), 0);
    // 自动高度按导出排版行数计算；固定尺寸才用 DOM 高度兜底，防止手动框裁切
    const layoutH = (lines.length + extraLines) * lh + paraBreaks * t.paraSpacing;
    const ink = textInkFit(el, lines);
    const inkH = layoutH + ink.padTop + ink.padBottom;
    const needH = mode === 'fixed'
        ? round2(Math.max(lh, measureTextDom(el, maxW).h, inkH))
        : round2(Math.max(lh, inkH));
    if (mode === 'autoH' || needH > el.h || (shrinkFixed && needH < el.h)) el.h = needH;
}

/** 手动缩放前记住自动模式，离开选中后再恢复紧贴内容 */
const autoModeBeforeManual = new WeakMap<CanvasElement, TextSizeMode>();
let lastSelectionIds = new Set<string>();
let restoringTextFit = false;

export function rememberTextAutoMode(el: CanvasElement): void {
    if (el.type !== 'text' || !el.text || !el.text.sizeMode || el.text.sizeMode === 'fixed') return;
    if (!autoModeBeforeManual.has(el)) autoModeBeforeManual.set(el, el.text.sizeMode);
}
export function forgetTextAutoMode(el: CanvasElement): void {
    autoModeBeforeManual.delete(el);
}
function restoreTextAutoMode(el: CanvasElement): boolean {
    const mode = autoModeBeforeManual.get(el);
    if (!mode || el.type !== 'text' || !el.text || el.text.sizeMode !== 'fixed') return false;
    autoModeBeforeManual.delete(el);
    el.text.sizeMode = mode;
    applyAutoSize(el);
    textFitCache.set(el, textFitSignature(el));
    return true;
}
function syncSelectionFitOnce(): boolean {
    if (restoringTextFit || state.isTextEditing) return false;
    const current = new Set(state.selection);
    const leaving = [...lastSelectionIds].filter(id => !current.has(id));
    lastSelectionIds = current;
    if (!leaving.length) return false;
    restoringTextFit = true;
    let changed = false;
    try {
        leaving.forEach(id => {
            const el = getEl(id);
            if (el && restoreTextAutoMode(el)) { syncElement(id); changed = true; }
        });
    } finally { restoringTextFit = false; }
    return changed;
}

const textFitCache = new WeakMap<CanvasElement, string>();
function textFitSignature(el: CanvasElement): string {
    const t = el.text!;
    return JSON.stringify([el.w, el.h, t.fontSize, t.fontFamily, t.fontWeight, t.lineHeight,
        t.letterSpacing, t.paraSpacing, t.indent, t.align, t.sizeMode,
        t.runs.map(r => [r.text, r.bold, r.italic, r.underline, r.color])]);
}
/** 批量修复外部 / 历史数据中的文本框；tightenFixed 会把旧文件中的固定框改成自动紧贴；force 忽略缓存强制重测 */
export function repairTextFit(els: readonly CanvasElement[], tightenFixed = false, force = false): number {
    let repaired = 0;
    els.forEach(el => {
        if (el.type !== 'text' || !el.text) return;
        if (el.legacyTextLayoutPreserved) return;
        if (state.isTextEditing && state.editingId === el.id) return;
        if (tightenFixed && el.text.sizeMode === 'fixed' && !autoModeBeforeManual.has(el)) {
            el.text.sizeMode = 'autoWH';
        }
        const before = textFitSignature(el);
        if (!force && textFitCache.get(el) === before) return;
        applyAutoSize(el, tightenFixed || force);
        const after = textFitSignature(el);
        textFitCache.set(el, after);
        if (after !== before) repaired++;
    });
    return repaired;
}

/** 字体子集异步加载后重测当前文字，避免用回退字体测量出的多余高度被保留 */
export function refitTextAfterFonts(el: CanvasElement): void {
    if (el.type !== 'text' || !el.text) return;
    const t = el.text;
    const run = (): void => {
        if (state.isTextEditing && state.editingId === el.id) return;
        const before = `${el.w}|${el.h}|${t.sizeMode}`;
        applyAutoSize(el, true);
        const after = `${el.w}|${el.h}|${t.sizeMode}`;
        const sizeChanged = before !== after;
        // 宽高没变但带描边时，仍需重绘描边画布，避免继续显示回退字体
        const hasStroke = !!(el.stroke && el.stroke.width > 0);
        if (!sizeChanged && !hasStroke) return;
        syncElement(el.id);
        if (sizeChanged) scheduleCommit(120);
    };
    const fonts = typeof document !== 'undefined' ? document.fonts : null;
    if (fonts && typeof fonts.load === 'function') {
        const spec = `${t.fontWeight} ${t.fontSize}px ${t.fontFamily}`;
        const text = t.runs.map(r => r.text).join('');
        void fonts.load(spec, text).then(run).catch(() => { /* 字体加载失败时保持当前尺寸 */ });
    } else {
        run();
    }
}

/** 载入 / 导入后对全部文字按实际字体子集重测，修复回退字体造成的多余行高 */
export function refitAllTextAfterFonts(els: readonly CanvasElement[]): void {
    els.forEach(el => { if (el.type === 'text' && el.text) refitTextAfterFonts(el); });
}
export function updateTextStats(el: CanvasElement | null): void {
    const n = $('textStats');
    if (!n || !el || el.type !== 'text') return;
    const t = el.text!;
    const text = t.runs.map(r => r.text).join('');
    const chars = text.replace(/\n/g, '').length;
    const ctx = textMeasureCtx();
    const maxW = t.sizeMode === 'autoWH' ? 1e9 : el.w;
    const lines = layoutText(el, maxW, (run, s) => canvasTextWidth(ctx, t, run, s)).length;
    const modeNames: Record<TextSizeMode, string> = { fixed: '固定尺寸', autoH: '自动高度', autoWH: '自动宽高' };
    const mode = modeNames[t.sizeMode] || '固定尺寸';
    n.textContent = `${chars} 字符 · ${lines} 行 · ${mode}`;
}
export function syncNodeTransform(el: CanvasElement, d: HTMLDivElement): void {
    const s = d.style;
    const renderH = el.type === 'line' ? lineHeightFor(el) : el.h;
    s.left = el.x + 'px';
    s.top = el.y + 'px';
    s.width = el.w + 'px';
    s.height = renderH + 'px';
    s.transform = `rotate(${el.rotation}deg) skew(${el.skewX || 0}deg, ${el.skewY || 0}deg)`;
    s.transformOrigin = `${el.pivotX * 100}% ${el.pivotY * 100}%`;
    s.zIndex = String(el.zIndex);
    s.opacity = String(el.opacity);
    d.dataset.locked = String(el.locked);
    d.dataset.exportVisible = String(el.exportVisible);
    d.dataset.rotation = String(el.rotation);
    d.dataset.skewX = String(el.skewX || 0);
    d.dataset.skewY = String(el.skewY || 0);
    d.dataset.visible = String(el.visible);
    d.classList.toggle('group-member', !!el.groupId);
    d.classList.toggle('linked', !!el.linkId);
    d.classList.toggle('text-auto-wh', el.type === 'text' && el.text?.sizeMode === 'autoWH');
    d.classList.toggle('flip-x', !!el.flipX);
    d.classList.toggle('flip-y', !!el.flipY);
    s.mixBlendMode = el.blendMode && el.blendMode !== 'normal' ? el.blendMode : '';
    // 作为剪切蒙版的元素默认只提供轮廓不直接渲染；被选中时暂时显示便于编辑
    const hiddenAsMask = clipMaskIdSet(state.model.elements).has(el.id) && !state.selection.includes(el.id);
    s.display = el.visible && !hiddenAsMask ? '' : 'none';

    const pivot = d.querySelector<HTMLElement>('.pivot-handle');
    if (pivot) {
        pivot.style.left = (el.pivotX * 100) + '%';
        pivot.style.top = (el.pivotY * 100) + '%';
        pivot.classList.toggle('custom', Math.abs(el.pivotX - 0.5) > 0.001 || Math.abs(el.pivotY - 0.5) > 0.001);
        d.classList.toggle('pivot-custom', Math.abs(el.pivotX - 0.5) > 0.001 || Math.abs(el.pivotY - 0.5) > 0.001);
    }
}

/** 线条渐变：实线用 CSS 渐变铺满线身，虚线/点线用遮罩裁形，波浪线用整条 SVG 渐变 */
function renderLineGradient(ss: CSSStyleDeclaration, ln: LineSpec, g: StrokeGradient, w: number, h: number): void {
    ss.clipPath = 'none';
    ss.borderRadius = '0';
    if (ln.style === 'wavy') {
        ss.backgroundImage = `url("${wavyGradientDataURI(ln, g, w, h)}")`;
        ss.backgroundRepeat = 'no-repeat';
        ss.backgroundSize = '100% 100%';
        return;
    }
    ss.background = fillToCSS(gradientToFill(g, ln.color));
    if (ln.style === 'dashed') {
        const mask = lineDashMask(ln);
        ss.maskImage = mask; ss.webkitMaskImage = mask;
        ss.maskSize = '100% 100%'; ss.webkitMaskSize = '100% 100%';
        ss.maskRepeat = 'no-repeat'; ss.webkitMaskRepeat = 'no-repeat';
    } else if (ln.style === 'dotted') {
        const dot = lineDotMask(ln);
        ss.maskImage = dot.image; ss.webkitMaskImage = dot.image;
        ss.maskSize = dot.size; ss.webkitMaskSize = dot.size;
        ss.maskRepeat = 'repeat-x'; ss.webkitMaskRepeat = 'repeat-x';
        ss.maskPosition = '0 0'; ss.webkitMaskPosition = '0 0';
    }
}

export function syncClipPath(el: CanvasElement, d: HTMLDivElement): void {
    const inner = d.querySelector<HTMLElement>('.clip-inner');
    if (!inner) return;
    const mask = el.clipId ? clipMaskOf(el, state.model.elements) : null;
    const data = mask ? clipPathD(clipPointsForTarget(el, mask)) : '';
    inner.style.clipPath = data ? `path('${data}')` : '';
}

/** 统一设置元素上的 CSS 透明度蒙版（100% 拉伸、不平铺） */
function applyAlphaMaskStyle(node: HTMLElement | SVGSVGElement | CSSStyleDeclaration, mask: string): void {
    const st = 'style' in node ? node.style : node;
    st.maskImage = mask;
    st.webkitMaskImage = mask;
    st.maskSize = mask ? '100% 100%' : '';
    st.webkitMaskSize = mask ? '100% 100%' : '';
    st.maskRepeat = mask ? 'no-repeat' : '';
    st.webkitMaskRepeat = mask ? 'no-repeat' : '';
}

export function syncNode(el: CanvasElement, d: HTMLDivElement): void {
    syncNodeTransform(el, d);
    syncClipPath(el, d);
    const renderH = el.type === 'line' ? lineHeightFor(el) : el.h;
    // 透明蒙版统一挂在 .clip-inner 上：覆盖填充、图片、曲线与描边叠加层，不影响选中框/节点手柄；
    // 与 .shape-layer 上的月牙/布尔遮罩分层嵌套，天然做交集而互不覆盖。
    const shape = d.querySelector<HTMLElement>('.shape-layer');
    if (!shape) return;
    const ss = shape.style;
    ss.cssText = '';
    ss.width = '100%'; ss.height = '100%';
    const clip = shapeClipPath(el);
    ss.borderRadius = el.type === 'circle' ? (clip ? '0' : '50%') : el.borderRadius + 'px';
    if (clip) ss.clipPath = clip;

    if (el.type === 'line') {
        const ln = el.line!;
        const g = el.stroke && el.stroke.gradient ? el.stroke.gradient : null;
        // 圆点 / 方块等以端点为中心的装饰，线身要让出轮廓，避免穿透空心款内部
        const insetStart = capShaftInset(ln.startCap, ln);
        const insetEnd = capShaftInset(ln.endCap, ln);
        if (insetStart > 0 || insetEnd > 0) {
            ss.left = insetStart + 'px';
            ss.width = Math.max(1, el.w - insetStart - insetEnd) + 'px';
        }
        if (g) {
            renderLineGradient(ss, ln, g, el.w, renderH);
        } else if (ln.style === 'wavy') {
            const uri = wavyDataURI(ln);
            ss.backgroundImage = `url("${uri}")`;
            ss.backgroundRepeat = 'repeat-x';
            ss.backgroundPosition = 'center';
            ss.clipPath = 'none';
            ss.borderRadius = '0';
        } else {
            if (ln.style === 'solid' && (ln.lineCap || 'round') === 'round') {
                // 圆头：填充圆角胶囊，与 PNG / SVG 的 round 端帽一致
                ss.background = ln.color;
                ss.borderRadius = (ln.width / 2) + 'px';
            } else {
                ss.borderTop = `${ln.width}px ${ln.style} ${ln.color}`;
                ss.borderRadius = '0';
            }
            ss.clipPath = 'none';
        }
        const caps = d.querySelector<SVGSVGElement>('.line-caps');
        if (caps) {
            caps.setAttribute('viewBox', `0 0 ${Math.max(1, el.w)} ${Math.max(1, renderH)}`);
            const startPaint = lineCapPaint(ln, g, 'start');
            const endPaint = lineCapPaint(ln, g, 'end');
            caps.innerHTML = lineCapsMarkup(ln, el.w, renderH, startPaint, endPaint);
        }
    } else if (el.type === 'curve') {
        ss.background = 'transparent';
        ss.clipPath = 'none';
        ss.borderRadius = '0';
        syncCurveNode(el, d, renderH);
        const caps = d.querySelector<SVGSVGElement>('.line-caps');
        if (caps) {
            const ln = el.line!;
            const g = el.stroke && el.stroke.gradient ? el.stroke.gradient : null;
            caps.setAttribute('viewBox', `0 0 ${Math.max(1, el.w)} ${Math.max(1, renderH)}`);
            caps.innerHTML = curveCapsMarkup(ln, el.curve!, el.w, renderH, lineCapPaint(ln, g, 'start'), lineCapPaint(ln, g, 'end'));
        }
    } else if (el.type === 'table') {
        // 表格底色完全由单元格 / 表头 / 行列底色控制；元素自身不铺底色，transparent 单元格透出画布与下层物件
        ss.background = 'transparent';
        ss.overflow = 'hidden';
        ss.borderRadius = el.borderRadius + 'px';
        syncTableLayer(el, d);
    } else if (el.type === 'dimension') {
        ss.background = 'transparent';
        ss.overflow = 'visible';
        ss.borderRadius = '0';
        const svg = d.querySelector<SVGSVGElement>('.dimension-svg');
        if (svg && el.dimension) {
            svg.setAttribute('viewBox', `0 0 ${Math.max(1, el.w)} ${Math.max(1, el.h)}`);
            svg.setAttribute('width', String(Math.max(1, el.w)));
            svg.setAttribute('height', String(Math.max(1, el.h)));
            svg.innerHTML = dimensionSvgMarkup(el.dimension, el.x, el.y);
        }
    } else if (el.type === 'text') {
        ss.background = 'transparent';
        ss.clipPath = 'none';
        ss.borderRadius = '0';
        const editing = !!(state.isTextEditing && state.editingId === el.id);
        const tc = d.querySelector<HTMLElement>('.text-content');
        if (tc) {
            // 编辑态不重建 innerHTML（避免打断光标 / IME），但同步对齐、行高、字间距等容器级样式
            if (editing) applyTextContainerStyle(tc, el);
            else renderRuns(tc, el);
        }
        syncTextStrokeCanvas(el, d);
        // 投影作用于可见文本层：无描边时是 .text-content，有描边时是整块描边画布（两者互斥显示）
        const tf = shapeFilter(el, !editing);
        if (tc) tc.style.filter = tf;
        const scv = d.querySelector<HTMLCanvasElement>('.text-stroke-canvas');
        if (scv) scv.style.filter = tf;
        // 文本填充与描边统一由 .clip-inner 的透明蒙版处理（此处清理旧的独立蒙版防止叠加两次）
        [tc, scv].forEach(node => { if (node) applyAlphaMaskStyle(node, ''); });
    } else {
        const imageURL = el.image
            ? (el.svgEditable ? svgAssetURL(el, state.assets[el.image.originalAssetId]) : state.assets[el.image.assetId]) || null
            : null;
        // 填充保持原始渐变方向/模式，不再用 visualFill 覆盖；透明效果交给外层蒙版
        ss.background = imageURL ? 'transparent' : fillToCSS(el.fill);
        if (imageURL) {
            ss.backgroundImage = `url("${imageURL}")`;
            ss.backgroundSize = fitBackgroundSize(imageFitOf(el.image));
            ss.backgroundPosition = 'center';
            ss.backgroundRepeat = 'no-repeat';
        }
        const filter = shapeFilter(el);
        const blur = el.light ? `blur(${lightBlurPx(el.light)}px)` : '';
        const inner = d.querySelector<HTMLElement>('.clip-inner');
        // 两类情况把高斯模糊提到外层 .clip-inner（连同描边叠加层一起模糊）：
        // 1) 多边形形状用 clip-path 裁形（如聚光灯光锥梯形）：clip-path 在 filter 之后生效，会把模糊边缘切硬；
        // 2) 绑定轮廓逆光：填充已关闭，光晕来自外侧描边，必须让描边叠加层也被模糊
        const boundRimGlow = !!el.light && el.light.kind === 'rim' && el.light.role === 'rim' && !!el.light.bindId;
        if (blur && inner && (clip || boundRimGlow)) {
            ss.filter = filter;
            inner.style.filter = blur;
        } else {
            if (inner) inner.style.filter = '';
            const combined = [filter, blur].filter(Boolean).join(' ');
            if (combined) ss.filter = combined;
        }
        // 轮廓逆光 / 布尔资产遮罩在 .shape-layer 上，透明渐变在 .clip-inner 上：分层嵌套取交集
        if (el.maskAssetId && state.assets[el.maskAssetId]) {
            applyAlphaMaskStyle(ss, `url("${state.assets[el.maskAssetId]}")`);
        } else if (hasLightArcMask(el)) {
            applyAlphaMaskStyle(ss, lightArcMaskCSS(el, el.w, renderH));
        } else {
            applyAlphaMaskStyle(ss, '');
        }
        // 极小纯色圆点（< 8px）：CSS border-radius:50% 在亚像素尺寸/位置下会被浏览器取整成扁椭圆，
        // 移动时形状闪烁；改用内联 SVG 正圆（xMidYMid meet 保持正圆），与导出矢量几何一致。
        if (el.type === 'circle' && el.w < 8 && el.h < 8 && !imageURL && !clip &&
            el.fill.enabled && el.fill.mode === 'solid') {
            let svg = shape.querySelector<SVGSVGElement>('.tiny-circle');
            if (!svg) {
                svg = document.createElementNS(SVG_NS, 'svg');
                svg.setAttribute('class', 'tiny-circle');
                svg.setAttribute('viewBox', '0 0 100 100');
                svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
                const cc = document.createElementNS(SVG_NS, 'circle');
                cc.setAttribute('cx', '50'); cc.setAttribute('cy', '50'); cc.setAttribute('r', '50');
                svg.appendChild(cc);
                shape.appendChild(svg);
            }
            const cc = svg.firstElementChild;
            cc?.setAttribute('fill', el.fill.color);
            cc?.setAttribute('fill-opacity', String(el.fill.alpha === undefined ? 1 : el.fill.alpha));
            ss.background = 'none';
            ss.borderRadius = '0';
        } else {
            shape.querySelector('.tiny-circle')?.remove();
        }
    }

    // 非线条元素统一透明蒙版：与 light.arc 月牙遮罩分层互不覆盖
    const clipInner = d.querySelector<HTMLElement>('.clip-inner');
    if (clipInner) applyAlphaMaskStyle(clipInner, el.type === 'line' ? '' : (el.transparency && supportsTransparency(el) ? transparencyMaskCSS(el) : ''));

    const ov = d.querySelector<SVGSVGElement>('.stroke-overlay');
    if (ov) {
        ov.setAttribute('viewBox', `0 0 ${el.w} ${renderH}`);
        ov.innerHTML = strokeOverlayMarkup(el, el.w, renderH);
        const f = shapeFilter(el);
        ov.style.filter = f || '';
    }
}
/* -------------------- 原生表格 DOM 渲染（几何来自 computeTableLayout） -------------------- */
export interface TableCellTextLayout {
    lines: TextLine[];
    lh: number;
    style: TextStyle;
    maxW: number;
    widths: number[];
}

/** 单元格自动换行：DOM / PNG / SVG / PDF 共用 layoutText 行模型，避免换行错位 */
export function tableCellTextLayout(cell: TableCellRect, ctx?: CanvasRenderingContext2D): TableCellTextLayout {
    const style: TextStyle = {
        runs: cell.runs,
        fontSize: cell.fontSize,
        fontFamily: cell.fontFamily,
        fontWeight: cell.fontWeight,
        lineHeight: cell.lineHeight,
        lineSpacing: cell.lineSpacing,
        letterSpacing: cell.letterSpacing,
        paraSpacing: 0,
        indent: 0,
        align: cell.align,
        sizeMode: 'fixed'
    };
    const c = ctx || textMeasureCtx();
    const maxW = Math.max(1, cell.w - cell.padding * 2);
    const pseudo = { text: style } as CanvasElement;
    const lines = layoutText(pseudo, maxW, (run, text) => canvasTextWidth(c, style, run, text));
    const widths = lines.map(tokens => tokens.reduce((a, tok) => a + tok.w, 0) + Math.max(0, tokens.length - 1) * style.letterSpacing);
    return { lines, lh: textLineHeight(cell.fontSize, style.lineHeight, style.lineSpacing), style, maxW, widths };
}

/** 表格单元格文本块 DOM（单个单元格内联编辑时不重建，避免打断光标） */
function tableCellTextHTML(cell: TableCellRect, layout: TableCellTextLayout): string {
    const justify = cell.align === 'center' ? 'center' : cell.align === 'right' ? 'flex-end' : 'flex-start';
    const linesHTML = layout.lines.map(tokens => {
        const spans = tokens.map(tok => {
            const r = tok.run;
            const cs = [r.color || cell.textColor ? `color:${r.color || cell.textColor}` : '',
                r.bold ? 'font-weight:700' : (cell.fontWeight !== 400 ? `font-weight:${cell.fontWeight}` : ''),
                r.italic ? 'font-style:italic' : '',
                r.underline ? 'text-decoration:underline' : ''].filter(Boolean).join(';');
            return `<span${cs ? ' style="' + cs + '"' : ''}>${escapeHTML(tok.text)}</span>`;
        }).join('');
        return `<div class="table-cell-line" style="height:${round2(layout.lh)}px;line-height:${round2(layout.lh)}px">${spans}</div>`;
    }).join('');
    const ls = cell.letterSpacing ? `letter-spacing:${round2(cell.letterSpacing)}px;` : '';
    return `<div class="table-cell-text" style="text-align:${cell.align};font-family:${escapeHTML(cell.fontFamily)};font-size:${round2(cell.fontSize)}px;font-weight:${cell.fontWeight};${ls}justify-content:${justify}">${linesHTML}</div>`;
}

export interface TableDiagLabelLayout {
    region: TableDiagRegion;
    lines: TextLine[];
    lh: number;
    style: TextStyle;
    widths: number[];
}

/** 斜线表头区域文字排版：按区域框宽自动换行，字号已在 table-core 中按空间拟合 */
export function tableDiagLabelLayout(cell: TableCellRect, region: TableDiagRegion, ctx?: CanvasRenderingContext2D): TableDiagLabelLayout {
    const style: TextStyle = {
        runs: [{ text: region.text, bold: false, italic: false, underline: false, color: '' }],
        fontSize: region.fontSize,
        fontFamily: cell.fontFamily,
        fontWeight: cell.fontWeight,
        lineHeight: 1.2,
        lineSpacing: cell.lineSpacing,
        letterSpacing: cell.letterSpacing,
        paraSpacing: 0,
        indent: 0,
        align: 'center',
        sizeMode: 'fixed'
    };
    const c = ctx || textMeasureCtx();
    const maxW = Math.max(1, region.w);
    const pseudo = { text: style } as CanvasElement;
    const lines = layoutText(pseudo, maxW, (run, text) => canvasTextWidth(c, style, run, text));
    const widths = lines.map(tokens => tokens.reduce((a, tok) => a + tok.w, 0) + Math.max(0, tokens.length - 1) * style.letterSpacing);
    return { region, lines, lh: textLineHeight(region.fontSize, style.lineHeight, style.lineSpacing), style, widths };
}

/** 斜线表头标签 DOM：每个区域按自适应字号与位置独立绘制文字 */
function tableDiagHTML(cell: TableCellRect): string {
    if (!cell.diagRegions.length) return '';
    const labels = cell.diagRegions.map(region => {
        if (!region.text.trim()) return '';
        const l = tableDiagLabelLayout(cell, region);
        const linesHTML = l.lines.map(tokens => {
            const spans = tokens.map(tok => `<span>${escapeHTML(tok.text)}</span>`).join('');
            return `<div class="table-cell-line" style="height:${round2(l.lh)}px;line-height:${round2(l.lh)}px">${spans}</div>`;
        }).join('');
        const deco = `${cell.italic ? 'font-style:italic;' : ''}${cell.underline ? 'text-decoration:underline;' : ''}`;
        const rot = region.rotation ? `transform:rotate(${round2(region.rotation)}deg);transform-origin:center center;` : '';
        const ls = cell.letterSpacing ? `letter-spacing:${round2(cell.letterSpacing)}px;` : '';
        return `<div class="table-diag-label" style="left:${round2(region.x - cell.x)}px;top:${round2(region.y - cell.y)}px;width:${round2(region.w)}px;height:${round2(region.h)}px;font-family:${escapeHTML(cell.fontFamily)};font-size:${round2(region.fontSize)}px;font-weight:${cell.fontWeight};${ls}${deco}${rot}color:${cell.textColor}">${linesHTML}</div>`;
    }).join('');
    return `<div class="table-diag-labels">${labels}</div>`;
}

function escapeHTML(s: string): string {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 同步编辑器 DOM 表格层：背景 + 对齐文本 + SVG 边框，四端共用 computeTableLayout */
export function syncTableLayer(el: CanvasElement, d: HTMLDivElement): TableLayout | null {
    const layer = d.querySelector<HTMLElement>('.table-layer');
    if (!layer || !el.table) return null;
    const spec = el.table;
    const layout = computeTableLayout(spec, el.w, el.h);
    const editing = state.tableEditingCell && state.tableEditingCell.elId === el.id
        ? state.tableEditingCell : null;
    const cellsHTML = layout.cells.map(cell => {
        const jc = cell.align === 'center' ? 'center' : cell.align === 'right' ? 'flex-end' : 'flex-start';
        const ai = cell.vAlign === 'top' ? 'flex-start' : cell.vAlign === 'bottom' ? 'flex-end' : 'center';
        const bg = cell.bgColor && cell.bgColor !== 'transparent' ? `background:${cell.bgColor}` : 'background:transparent';
        const isEditing = !!(editing && editing.r === cell.r && editing.c === cell.c);
        const textHTML = cell.diagonal > 0
            ? tableDiagHTML(cell)
            : isEditing
                ? `<div class="table-cell-text" style="text-align:${cell.align};font-family:${escapeHTML(cell.fontFamily)};font-size:${round2(cell.fontSize)}px;font-weight:${cell.fontWeight}"></div>`
                : tableCellTextHTML(cell, tableCellTextLayout(cell));
        const padCSS = `${round2(cell.padTop)}px ${round2(cell.padding)}px ${round2(cell.padding)}px ${round2(cell.padding)}px`;
        return `<div class="table-cell${isEditing ? ' editing' : ''}" data-r="${cell.r}" data-c="${cell.c}" `
            + `style="left:${round2(cell.x)}px;top:${round2(cell.y)}px;width:${round2(cell.w)}px;height:${round2(cell.h)}px;`
            + `${bg};color:${cell.textColor};padding:${padCSS};justify-content:${jc};align-items:${ai}">${textHTML}</div>`;
    }).join('');
    const bordersHTML = layout.borders.map(b => {
        const dash = tableDashArray(b.width, b.style);
        return `<line x1="${round2(b.x1)}" y1="${round2(b.y1)}" x2="${round2(b.x2)}" y2="${round2(b.y2)}" `
            + `stroke="${b.color}" stroke-width="${round2(b.width)}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
    }).join('');
    layer.innerHTML = `<div class="table-cells" style="width:${round2(layout.width)}px;height:${round2(layout.height)}px">${cellsHTML}</div>`
        + `<svg class="table-borders" viewBox="0 0 ${round2(layout.width)} ${round2(layout.height)}" `
        + `width="${round2(layout.width)}" height="${round2(layout.height)}" aria-hidden="true">${bordersHTML}</svg>`;
    return layout;
}

/** 文本描边显示层：与 PNG 导出共用同一套分层渲染，保证内外对齐一致 */
function syncTextStrokeCanvas(el: CanvasElement, d: HTMLDivElement): void {
    const cv = d.querySelector<HTMLCanvasElement>('.text-stroke-canvas');
    if (!cv) return;
    const st = el.stroke;
    const enabled = !!st && st.width > 0;
    d.classList.toggle('has-text-stroke', enabled);
    if (!enabled || (state.isTextEditing && state.editingId === el.id)) {
        cv.style.display = 'none';
        return;
    }
    const maxDim = Math.max(1, el.w, el.h) + Math.min(st!.width, 60) * 2 + 16;
    const scale = Math.min(2, Math.max(0.5, 4096 / maxDim));
    const layers = textStrokeLayers(el, scale);
    if (!layers) { cv.style.display = 'none'; return; }
    cv.style.display = 'block';
    if (cv.width !== layers.fill.width) cv.width = layers.fill.width;
    if (cv.height !== layers.fill.height) cv.height = layers.fill.height;
    cv.style.width = (layers.w + layers.pad * 2) + 'px';
    cv.style.height = (layers.h + layers.pad * 2) + 'px';
    cv.style.left = (-layers.pad) + 'px';
    cv.style.top = (-layers.pad) + 'px';
    const c = cv.getContext('2d');
    if (!c) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    c.drawImage(layers.fill, 0, 0);
    c.drawImage(layers.stroke, 0, 0);
    if (!cv.dataset.fontHooked) {
        cv.dataset.fontHooked = '1';
        const fonts = document.fonts;
        if (fonts && fonts.ready) {
            void fonts.ready.then(() => {
                const e2 = getEl(el.id), d2 = nodeMap.get(el.id);
                if (e2 && d2) syncTextStrokeCanvas(e2, d2);
            });
        }
    }
}
/** 同步曲线路径、节点方块、控制柄与切线。节点数量变化时重建手柄 DOM */
export function syncCurveNode(el: CanvasElement, d: HTMLDivElement, h: number): void {
    const c = el.curve!, ln = el.line!, w = el.w;
    const cv = d.querySelector<SVGSVGElement>('.curve-svg');
    if (cv) {
        cv.setAttribute('viewBox', `0 0 ${w} ${h}`);
        cv.setAttribute('preserveAspectRatio', 'none');
        const fd = curveFillOn(el) ? fillDefs('cf_' + el.id, el.fill) : null;
        const sg = curveStrokeOn(el) ? el.stroke?.gradient : null;
        const d = curvePathD(c, w, h);
        // 闭合路径置入图片：以曲线路径为 clipPath 裁切图片，导出与画布一致
        const imgURL = c.closed && el.image
            ? (el.svgEditable ? svgAssetURL(el, state.assets[el.image.originalAssetId]) : state.assets[el.image.assetId]) || null
            : null;
        const clipId = 'cim_' + el.id;
        const defs = cv.querySelector('defs');
        if (defs) {
            defs.innerHTML = (fd ? fd.def : '') + (sg ? strokeDefMarkup('csg_' + el.id, sg) : '')
                + (imgURL ? `<clipPath id="${clipId}" clipPathUnits="userSpaceOnUse"><path d="${d}" fill-rule="${c.fillRule || (c.subpaths?.length ? 'evenodd' : 'nonzero')}"/></clipPath>` : '');
        }
        // 只取顶层可见路径：defs 的 clipPath 内也有 <path>，用泛匹配 insertBefore 会抛 NotFoundError
        let path = cv.querySelector<SVGPathElement>(':scope > path.curve-path');
        if (!path) {
            path = document.createElementNS(SVG_NS, 'path');
            path.setAttribute('class', 'curve-path');
            cv.appendChild(path);
        }
        let image = cv.querySelector<SVGImageElement>('image.curve-image');
        if (imgURL) {
            if (!image) {
                image = document.createElementNS(SVG_NS, 'image');
                image.setAttribute('class', 'curve-image');
                cv.insertBefore(image, path);
            }
            const fit = imageFitOf(el.image!);
            const par = fit === 'fill' ? 'none' : fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet';
            image.setAttribute('x', '0'); image.setAttribute('y', '0');
            image.setAttribute('width', String(w)); image.setAttribute('height', String(h));
            image.setAttribute('preserveAspectRatio', par);
            image.setAttribute('clip-path', `url(#${clipId})`);
            image.setAttribute('href', imgURL);
            image.style.display = '';
        } else if (image) image.style.display = 'none';
        if (path) {
            path.setAttribute('d', d);
            path.setAttribute('fill-rule', c.fillRule || (c.subpaths?.length ? 'evenodd' : 'nonzero'));
            path.setAttribute('fill', imgURL ? 'none' : (fd ? fd.ref : 'none'));
            path.setAttribute('stroke', sg ? `url(#csg_${el.id})` : ln.color);
            path.setAttribute('stroke-width', String(curveStrokeOn(el) ? ln.width : 0));
            // Open pen paths terminate exactly at their anchor (important for snapped endpoints).
            // Keep round joins so corners inside the path remain smooth.
            path.setAttribute('stroke-linecap', c.closed || c.lineCap === 'round' ? 'round' : 'butt');
            path.setAttribute('stroke-linejoin', 'round');
            const dash = lineDashArray(ln);
            if (dash) path.setAttribute('stroke-dasharray', dash);
            else path.removeAttribute('stroke-dasharray');
        }
    }
    const nodes = c.nodes;
    let holder = d.querySelector<HTMLDivElement>('.curve-nodes');
    if (!holder || holder.childElementCount !== nodes.length * 3) {
        if (!holder) {
            holder = document.createElement('div');
            holder.className = 'curve-nodes';
            d.appendChild(holder);
        }
        holder.textContent = '';
        nodes.forEach((_, i) => {
            const nd = document.createElement('div');
            nd.className = 'curve-node';
            nd.dataset.i = String(i);
            nd.title = `节点 ${i + 1}：拖拽移动 · 双击删除 · Ctrl+点击切换平滑/尖角 · Ctrl+拖拽锚定移动`;
            holder!.appendChild(nd);
            ['in', 'out'].forEach(k => {
                const hd = document.createElement('div');
                hd.className = 'curve-ctrl';
                hd.dataset.i = String(i);
                hd.dataset.h = k;
                hd.title = '控制柄：拖拽调弧度 · Alt 断开对称 · Shift 15° 吸附';
                holder!.appendChild(hd);
            });
        });
    }
    // 切线层：当前节点的两条控制柄引线
    const guides = d.querySelector<SVGSVGElement>('.curve-guides');
    const sel = (state.nodeSel && state.nodeSel.id === el.id) ? state.nodeSel.i : -1;
    const selectedNodes = new Set(curveNodeIndices(state.nodeSel, el.id, nodes.length));
    if (guides) {
        guides.setAttribute('viewBox', `0 0 ${w} ${h}`);
        guides.setAttribute('preserveAspectRatio', 'none');
        const active = sel >= 0 ? nodes[sel] : null;
        if (!active || el.locked) {
            guides.textContent = '';
        } else {
            guides.textContent = '';
            (['in', 'out'] as const).forEach(k => {
                const has = k === 'in' ? curveNodeHasIn(active) : curveNodeHasOut(active);
                if (!has) return;
                const ln2 = document.createElementNS(SVG_NS, 'line');
                ln2.setAttribute('x1', String(active.x * w)); ln2.setAttribute('y1', String(active.y * h));
                ln2.setAttribute('x2', String((k === 'in' ? active.ix : active.ox) * w));
                ln2.setAttribute('y2', String((k === 'in' ? active.iy : active.oy) * h));
                guides.appendChild(ln2);
            });
        }
    }
    holder.querySelectorAll<HTMLDivElement>('.curve-node').forEach(nd => {
        const i = Number(nd.dataset.i), n = nodes[i];
        if (!n) return;
        nd.style.left = (n.x * 100) + '%';
        nd.style.top = (n.y * 100) + '%';
        nd.classList.toggle('sel', selectedNodes.has(i));
        nd.classList.toggle('active-node', sel === i);
    });
    holder.querySelectorAll<HTMLDivElement>('.curve-ctrl').forEach(hd => {
        const i = Number(hd.dataset.i), n = nodes[i];
        if (!n) return;
        const k = hd.dataset.h;
        const hx = k === 'in' ? n.ix : n.ox, hy = k === 'in' ? n.iy : n.oy;
        const has = k === 'in' ? curveNodeHasIn(n) : curveNodeHasOut(n);
        hd.style.left = (hx * 100) + '%';
        hd.style.top = (hy * 100) + '%';
        hd.classList.toggle('on', sel === i && has);
    });
}
export function syncElement(id: string): void {
    const el = getEl(id), d = nodeMap.get(id);
    if (el && d) syncNode(el, d);
    else renderAll();
    scheduleAlignHighlight();
    refreshRotateMarks();
    drawTransparencyGuides();
}
export function syncElementTransform(id: string): void {
    syncElementsTransform([id]);
}
export function syncElementsTransform(ids: readonly string[]): void {
    let complete = true;
    for (const id of ids) {
        const el = getEl(id), d = nodeMap.get(id);
        if (el && d) { syncNodeTransform(el, d); syncClipPath(el, d); }
        else complete = false;
    }
    if (!complete) { renderAll(); return; }
    // 蒙版被拖动 / 变换时，引用它的目标剪切轮廓随之更新（同步移动时结果不变）
    const moved = new Set(ids);
    state.model.elements.forEach(e => {
        if (!e.clipId || !moved.has(e.clipId) || moved.has(e.id)) return;
        const dd = nodeMap.get(e.id);
        if (dd) syncClipPath(e, dd);
    });
    scheduleAlignHighlight();
    refreshRotateMarks();
}
export function renderAll(): void {
    if (state.isTextEditing) finishTextEdit();   // 重建前先回写编辑内容，避免丢字
    repairTextFit(state.model.elements);          // 粘贴 / 导入 / 老文件中的欠高文本框自动补齐
    // 模型被整体替换（撤销 / 载入 / 新建）时丢弃钢笔草稿，避免画在旧坐标上
    if (state.pen) { state.pen = null; renderPenDraft(); }
    const c = $('canvas');
    c.textContent = '';
    nodeMap.clear();
    syncNodeSel();
    const frag = document.createDocumentFragment();
    sortedElements().forEach(el => {
        const d = buildNode(el);
        nodeMap.set(el.id, d);
        frag.appendChild(d);
    });
    c.appendChild(frag);
    const box = document.createElement('div');
    box.id = 'selectionBox';
    c.appendChild(box);
    applySelectionClasses();
    refreshStudioPanels();
    scheduleAlignHighlight();
}
export function applySelectionClasses(): void {
    // 多部件光组 / 原生组合按原子联动单元整体选中：任一成员在选区内即补齐其余成员
    const unitIds = expandAtomicUnits(state.selection);
    if (unitIds.length !== state.selection.length || unitIds.some((id, i) => id !== state.selection[i])) state.selection = unitIds;
    const restored = syncSelectionFitOnce();
    const set = new Set(state.selection);
    const solo = state.selection.length === 1 ? state.selection[0] : null;
    if (state.selection.length) state.guideSel = null;
    // 多选 / 整组：只保留一个「代表元素」显示选中框与缩放手柄（通常为贴合整体范围的元素，如背景底板）。
    // 其余成员仍保持 .active 选中语义与整体拖动/缩放，但不渲染各自的 8 个手柄与描边，避免密集节点遮挡画面、抢占其他物件的点选。
    let chromeId = solo;
    if (!chromeId && state.selection.length > 1) chromeId = pickChromeRepresentative(state.selection, getEl, getAABB, selectionAABB());
    nodeMap.forEach((d, id) => {
        const el = getEl(id);
        const active = set.has(id);
        d.classList.toggle('active', active);
        d.classList.toggle('solo', id === solo);
        d.classList.toggle('chrome-quiet', active && id !== chromeId);
        d.classList.toggle('transform-mode', state.transformMode && active && !!el && el.type !== 'text');
    });
    refreshRotateMarks();
    drawTransparencyGuides();
    syncNodeSel();
    // 选中状态变化后刷新曲线节点/控制柄的显示
    if (solo && nodeMap.has(solo)) {
        const el = getEl(solo);
        if (el && el.type === 'curve') syncElement(solo);
    }
    if (restored) scheduleCommit(0);
}
/** 曲线节点选择跟随当前单选对象；换选时自动选中第一个节点，控制柄随之可见 */
export function syncNodeSel(): void {
    const solo = state.selection.length === 1 ? getEl(state.selection[0]) : null;
    if (solo && solo.type === 'curve') {
        if (!state.nodeSel || state.nodeSel.id !== solo.id) state.nodeSel = { id: solo.id, i: 0, indices: [0] };
        const n = solo.curve!.nodes.length;
        const indices = curveNodeIndices(state.nodeSel, solo.id, n);
        if (!indices.length) state.nodeSel = { id: solo.id, i: 0, indices: [0] };
        else state.nodeSel = { id: solo.id, i: indices.includes(state.nodeSel.i) ? state.nodeSel.i : indices[indices.length - 1], indices };
    } else {
        state.nodeSel = null;
    }
}
export function syncCanvasSize(): void {
    const c = state.model.canvas;
    const canvas = $('canvas');
    canvas.style.width = c.w + 'px';
    canvas.style.height = c.h + 'px';
    canvas.style.background = fillToCSS(c.background);
    const unit = state.moveStepUnit || 'px';
    // 正在键入的输入框保留原文（否则小数点会被每次格式化抹掉）；另一侧/失焦/切单位时正常同步
    const wInput = $<HTMLInputElement>('canvasW'), hInput = $<HTMLInputElement>('canvasH');
    if (document.activeElement !== wInput) wInput.value = unit === 'px' ? String(Math.round(c.w)) : formatLengthDisplay(c.w, unit);
    if (document.activeElement !== hInput) hInput.value = unit === 'px' ? String(Math.round(c.h)) : formatLengthDisplay(c.h, unit);
    $<HTMLInputElement>('canvasW').title = `画布宽度（${unit}）`;
    $<HTMLInputElement>('canvasH').title = `画布高度（${unit}）`;
    const badge = $opt('canvasSizeUnit');
    if (badge) badge.textContent = unit;
    // 下拉框保持与当前画布尺寸匹配的规格；手动改成非预设尺寸时回落到占位项
    const presetSelect = $opt<HTMLSelectElement>('canvasPreset');
    if (presetSelect) {
        const matched = findCanvasPresetBySize(c.w, c.h);
        const nextValue = matched ? canvasPresetValue(matched) : '';
        if (presetSelect.value !== nextValue) presetSelect.value = nextValue;
    }
    syncContextbarAdaptiveWidths();
}
export function syncTransform(): void {
    const layer = $('transformLayer');
    layer.style.transform = `translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom})`;
    const lockScale = 1 / state.zoom;
    layer.style.setProperty('--lock-scale', String(lockScale));
    // 选中框 / 手柄按 1/zoom 折算，放大画布时保持屏幕恒定粗细与大小
    layer.style.setProperty('--ui-scale', String(lockScale));
    layer.style.setProperty('--lock-offset', (13 * lockScale) + 'px');
    $('zoomDisplay').textContent = Math.round(state.zoom * 100) + '%';
    $('viewport').style.backgroundPosition = `${state.pan.x}px ${state.pan.y}px`;
    onViewChanged();
}
