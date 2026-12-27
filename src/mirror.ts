/* 翻转与沿轴镜像：内容镜像存为 flipX/flipY；沿轴镜像按世界反射重建几何
 * 交互为两次点击：第一次捕捉轴线起点，移动时虚线预览轴线与镜像轮廓，第二次点击捕捉终点并确定 */
import { SVG_NS } from './constants';
import { state } from './state';
import { $, clamp, deepCopy, round2, toast, uid } from './utils';
import { curvePathD, getEl, nextZIndex, rekeyLightClones, validateElement } from './model';
import { renderAll, syncElement, syncElementsTransform } from './render';
import { commit } from './history';
import { viewportRect } from './view';
import { drawMeasure } from './measure';
import { nearestSnapPoint, SNAP_POINT_PX } from './snappoints';
import { mirrorElementThroughAxis, type MirrorAxis } from './mirror-geometry';
import { lineHeightFor } from './style';
import { shapePoints } from './shapes';
import { setSelection } from './selection';
import type { CanvasElement, MirrorItem, Point, SnapPoint } from './types';

const DEG = Math.PI / 180;

function clientToWorld(clientX: number, clientY: number): Point {
    const vr = viewportRect();
    return {
        x: (clientX - vr.left - state.pan.x) / state.zoom,
        y: (clientY - vr.top - state.pan.y) / state.zoom
    };
}

function unlockableSelection(): CanvasElement[] {
    return state.selection.map(getEl).filter((e): e is CanvasElement => !!e && !e.locked);
}

/** 左右翻转 / 上下翻转：切换内容镜像标记（选框与手柄方向不变） */
export function flipSelected(axis: 'x' | 'y'): void {
    const els = unlockableSelection();
    if (!els.length) { toast('请先选中未锁定的物件', 'error'); return; }
    els.forEach(el => {
        if (axis === 'x') el.flipX = !el.flipX;
        else el.flipY = !el.flipY;
        syncElement(el.id);
    });
    commit();
    toast(axis === 'x' ? '已左右翻转' : '已上下翻转', 'success');
}

/** 右键菜单入口：进入待命状态，之后依次点击捕捉轴线起点与终点 */
export function startMirrorPending(copy = false): void {
    if (state.mirrorPending) { cancelMirror(); return; }
    if (!unlockableSelection().length) { toast('请先选中要镜像的物件', 'error'); return; }
    state.mirrorPending = true;
    state.mirrorCopy = copy;
    $('viewport').classList.add('mirror-pending');
    toast('依次点击画布确定镜像轴起点与终点（Shift 吸附 15°，Alt 关闭捕捉）'
        + (copy ? '，完成后保留原件并生成镜像副本' : '，完成后原位镜像') + '，Esc 取消', 'success');
}

export function cancelMirror(): void {
    const it = state.interaction;
    if (it && it.kind === 'mirroraxis') {
        restoreMirrorItems(it.items);
        syncMirrorItems(it.items);
        state.interaction = null;
    }
    state.mirrorPending = false;
    state.mirrorCopy = false;
    const vp = $('viewport');
    vp.classList.remove('mirror-pending', 'mirror-axis-active');
    clearMirrorOverlay();
    const tip = $('sizeTooltip');
    if (tip) tip.style.display = 'none';
    drawMeasure();
}

/** 捕捉点命中：返回世界坐标与命中的捕捉点（Alt 或关闭智能捕捉时返回原始坐标）
 *  预览阶段原件不移动，因此起点与终点都允许捕捉被镜像物件自身的特征点 */
function snappedWorld(e: PointerEvent): { p: Point; snap: SnapPoint | null } {
    const w = clientToWorld(e.clientX, e.clientY);
    if (state.settings.snap && !e.altKey) {
        const t = nearestSnapPoint(w, SNAP_POINT_PX / state.zoom, new Set());
        if (t) return { p: { x: t.x, y: t.y }, snap: t };
    }
    return { p: w, snap: null };
}

/** 待命阶段悬停预览：指针靠近捕捉点时显示捕捉标记，不改变任何几何 */
export function previewMirrorSnap(e: PointerEvent): void {
    const { snap } = snappedWorld(e);
    drawMirrorOverlay(null, snap);
}

/** 第一次点击：捕捉轴线起点，进入「等待终点」阶段（不拖拽、不改动物件） */
export function beginMirrorAxis(e: PointerEvent): void {
    state.mirrorPending = false;
    const vp = $('viewport');
    vp.classList.remove('mirror-pending');
    vp.classList.add('mirror-axis-active');
    const { p: origin, snap } = snappedWorld(e);
    const items: MirrorItem[] = unlockableSelection().map(el => ({
        id: el.id, x: el.x, y: el.y, rotation: el.rotation,
        skewX: el.skewX || 0, skewY: el.skewY || 0, flipX: el.flipX, flipY: el.flipY
    }));
    if (!items.length) { cancelMirror(); return; }
    state.interaction = {
        kind: 'mirroraxis', start: origin, current: origin, active: false,
        copy: state.mirrorCopy, snap: null, items, phase: 'start'
    };
    drawMirrorOverlay(null, snap, origin);
    e.preventDefault();
}

/** 第二次点击：确定轴线终点，冻结当前预览并等待松手提交 */
export function captureMirrorEnd(e: PointerEvent): void {
    const it = state.interaction;
    if (!it || it.kind !== 'mirroraxis' || it.phase !== 'end') return;
    const { p, snap } = snappedWorld(e);
    it.current = p;
    it.snap = snap;
    const axis = mirrorAxisFrom(it, !snap && e.shiftKey);
    it.active = !!axis;
    drawMirrorOverlay(axis, snap);
    showMirrorTooltip(e, axis, it.copy);
    e.preventDefault();
}

function mirrorAxisFrom(it: { start: Point; current: Point }, snap: boolean): MirrorAxis | null {
    const dx = it.current.x - it.start.x, dy = it.current.y - it.start.y;
    if (Math.hypot(dx, dy) * state.zoom < 6) return null;
    let angle = Math.atan2(dy, dx) / DEG;
    if (snap) angle = Math.round(angle / 15) * 15;
    return { x: it.start.x, y: it.start.y, angle };
}

function restoreMirrorItems(items: MirrorItem[]): void {
    items.forEach(o => {
        const el = getEl(o.id);
        if (!el) return;
        el.x = o.x; el.y = o.y; el.rotation = o.rotation;
        el.skewX = o.skewX; el.skewY = o.skewY;
        el.flipX = o.flipX; el.flipY = o.flipY;
    });
}

function syncMirrorItems(items: MirrorItem[]): void {
    syncElementsTransform(items.map(o => o.id));
    drawMeasure();
}

/** 按当前轴线计算镜像后的几何副本（仅用于虚线预览，不写入模型） */
function mirroredCopies(axis: MirrorAxis): CanvasElement[] {
    const it = state.interaction;
    if (!it || it.kind !== 'mirroraxis') return [];
    return it.items.map(o => {
        const src = getEl(o.id);
        if (!src) return null;
        const copy = deepCopy(src);
        mirrorElementThroughAxis(copy, axis);
        return copy;
    }).filter((el): el is CanvasElement => !!el);
}

/** 虚线描边：与真实几何一致的轮廓（多边形 / 圆 / 圆角矩形 / 曲线 / 直线），三层高对比保证深浅底都可见 */
function mirrorOutlineMarkup(el: CanvasElement, w: number, h: number, zoom: number): string {
    const u = 1 / clamp(zoom, 0.05, 16);
    const dash = ` stroke-dasharray="${round2(7 * u)} ${round2(5 * u)}"`;
    const pts = shapePoints(el);
    const curveD = el.type === 'curve' ? curvePathD(el.curve, w, h) : '';
    const layer = (stroke: string, width: number): string => {
        const attrs = `fill="none" stroke="${stroke}" stroke-width="${round2(width)}"${dash} stroke-linejoin="round"`;
        if (el.type === 'line') {
            const lw = Math.max((el.line?.width || 2) * 0.6, width * 0.7);
            return `<line x1="0" y1="${round2(h / 2)}" x2="${w}" y2="${round2(h / 2)}"`
                + ` stroke="${stroke}" stroke-width="${round2(lw)}"${dash} />`;
        }
        if (el.type === 'curve') return `<path d="${curveD}" ${attrs} />`;
        if (pts) {
            return `<polygon points="${pts.map(([x, y]) => `${round2(x * w / 100)},${round2(y * h / 100)}`).join(' ')}" ${attrs}/>`;
        }
        if (el.type === 'circle') {
            return `<ellipse cx="${round2(w / 2)}" cy="${round2(h / 2)}" rx="${round2(w / 2)}" ry="${round2(h / 2)}" ${attrs}/>`;
        }
        const rx = Math.min(el.borderRadius, w / 2, h / 2);
        return `<rect x="0" y="0" width="${w}" height="${h}" rx="${round2(rx)}" ${attrs}/>`;
    };
    return layer('#10203f', 4.4 * u) + layer('#ffffff', 3.1 * u) + layer('#2f6bff', 2.1 * u);
}

function showMirrorTooltip(e: PointerEvent, axis: MirrorAxis | null, copy: boolean): void {
    const tip = $('sizeTooltip');
    if (!tip) return;
    if (!axis) { tip.style.display = 'none'; return; }
    tip.style.display = 'block';
    tip.style.left = (e.clientX + 15) + 'px';
    tip.style.top = (e.clientY + 15) + 'px';
    tip.textContent = `镜像轴 ∠ ${((Math.round(axis.angle) % 180) + 180) % 180}°`
        + (copy ? ' · 将创建副本' : '') + ' · 点击确定终点';
}

/** 鼠标移动（起点/终点两阶段共用）：只更新虚线预览，不改动真实物件 */
export function updateMirrorAxis(e: PointerEvent): void {
    const it = state.interaction;
    if (!it || it.kind !== 'mirroraxis') return;
    const { p, snap } = snappedWorld(e);
    it.current = p;
    it.snap = snap;
    // 命中捕捉点时端点精确落位，不再做 Shift 角度取整
    const axis = mirrorAxisFrom(it, !snap && e.shiftKey);
    it.active = !!axis;
    drawMirrorOverlay(axis, snap);
    showMirrorTooltip(e, axis, it.copy);
}

/** 第二次松手：按当前轴线提交镜像（原位反射或生成镜像副本） */
export function finishMirrorAxis(e?: PointerEvent): void {
    const it = state.interaction;
    if (!it || it.kind !== 'mirroraxis') return;
    const axis = mirrorAxisFrom(it, !it.snap && !!e?.shiftKey);
    const cancelled = e?.type === 'pointercancel';
    clearMirrorOverlay();
    const tip = $('sizeTooltip');
    if (tip) tip.style.display = 'none';
    if (axis && !cancelled) {
        const reflected = it.items.map(o => {
            const src = getEl(o.id);
            if (!src) return null;
            const m = deepCopy(src);
            mirrorElementThroughAxis(m, axis);
            return m;
        }).filter((el): el is CanvasElement => !!el);
        if (it.copy) {
            const idMap = new Map<string, string>();
            let z = nextZIndex();
            const clones = reflected.map(m => {
                const c = validateElement(m);
                c.id = uid('el'); c.zIndex = z++; c.locked = false;
                c.groupId = null; c.linkId = null;
                c.componentId = null; c.componentInstanceId = null; c.componentSourceId = null;
                idMap.set(m.id, c.id);
                return c;
            });
            // 光组镜像副本：重生成 groupId，origin/target 已在快照中反射，bindId 映射到副本
            rekeyLightClones(clones, reflected, idMap);
            state.model.elements.push(...clones);
            renderAll();
            setSelection(clones.map(c => c.id));
        } else {
            it.items.forEach(o => {
                const el = getEl(o.id);
                if (el) mirrorElementThroughAxis(el, axis);
            });
            syncMirrorItems(it.items);
        }
        commit();
        toast(it.copy ? '已生成镜像副本' : '已沿轴线镜像', 'success');
    } else {
        // 轴线未成形 / 手势被系统取消：恢复原状，不留下改动
        restoreMirrorItems(it.items);
        syncMirrorItems(it.items);
    }
    state.interaction = null;
    state.mirrorPending = false;
    state.mirrorCopy = false;
    const vp = $('viewport');
    vp.classList.remove('mirror-pending', 'mirror-axis-active');
}

function clearMirrorOverlay(): void {
    const layer = $('guidesLayer');
    if (layer) layer.textContent = '';
}

function svgLine(cls: string, x1: number, y1: number, x2: number, y2: number): SVGLineElement {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('class', cls);
    line.setAttribute('x1', String(round2(x1))); line.setAttribute('y1', String(round2(y1)));
    line.setAttribute('x2', String(round2(x2))); line.setAttribute('y2', String(round2(y2)));
    return line;
}

function drawMirrorOverlay(axis: MirrorAxis | null, snap: SnapPoint | null, origin: Point | null = null): void {
    const layer = $('guidesLayer');
    if (!layer) return;
    layer.textContent = '';
    const it = state.interaction;
    const mir = it && it.kind === 'mirroraxis' ? it : null;

    // 镜像物件的虚线轮廓预览：始终按当前轴线反射的几何绘制，原件保持不动
    if (mir && axis) {
        const ghosts = document.createElement('div');
        ghosts.className = 'mirror-ghost-layer';
        mirroredCopies(axis).forEach(el => {
            const renderH = el.type === 'line' ? lineHeightFor(el) : el.h;
            const g = document.createElement('div');
            g.className = 'mirror-ghost';
            g.style.left = (state.pan.x + el.x * state.zoom) + 'px';
            g.style.top = (state.pan.y + el.y * state.zoom) + 'px';
            g.style.width = (el.w * state.zoom) + 'px';
            g.style.height = (renderH * state.zoom) + 'px';
            g.style.transform = `rotate(${el.rotation}deg) skew(${el.skewX || 0}deg, ${el.skewY || 0}deg)`;
            g.style.transformOrigin = `${el.pivotX * 100}% ${el.pivotY * 100}%`;
            const flip = document.createElement('div');
            flip.className = 'mirror-ghost-flip';
            flip.style.transform = `scale(${el.flipX ? -1 : 1}, ${el.flipY ? -1 : 1})`;
            const svg = document.createElementNS(SVG_NS, 'svg');
            svg.setAttribute('viewBox', `0 0 ${Math.max(1, el.w)} ${Math.max(1, renderH)}`);
            svg.setAttribute('preserveAspectRatio', 'none');
            svg.innerHTML = mirrorOutlineMarkup(el, el.w, renderH, state.zoom);
            flip.appendChild(svg);
            g.appendChild(flip);
            ghosts.appendChild(g);
        });
        layer.appendChild(ghosts);
    }

    if (axis || origin) {
        const vr = viewportRect();
        const ax = state.pan.x + (axis ? axis.x : origin!.x) * state.zoom;
        const ay = state.pan.y + (axis ? axis.y : origin!.y) * state.zoom;
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'mirror-guide');
        if (axis) {
            const rad = axis.angle * DEG;
            const len = vr.width + vr.height;
            const dx = Math.cos(rad) * len, dy = Math.sin(rad) * len;
            svg.appendChild(svgLine('mirror-guide-ext', ax - dx, ay - dy, ax + dx, ay + dy));
        }
        if (mir && axis) {
            // 虚线段从起点延伸到光标在轴线上的投影，Shift 吸附时仍与轴线方向一致
            const rad = axis.angle * DEG;
            const vx = mir.current.x - mir.start.x, vy = mir.current.y - mir.start.y;
            const proj = vx * Math.cos(rad) + vy * Math.sin(rad);
            const ex = state.pan.x + (mir.start.x + Math.cos(rad) * proj) * state.zoom;
            const ey = state.pan.y + (mir.start.y + Math.sin(rad) * proj) * state.zoom;
            svg.appendChild(svgLine('mirror-guide-seg', ax, ay, ex, ey));
            const end = document.createElementNS(SVG_NS, 'circle');
            end.setAttribute('class', 'mirror-guide-end');
            end.setAttribute('cx', String(round2(ex))); end.setAttribute('cy', String(round2(ey)));
            end.setAttribute('r', '4');
            svg.appendChild(end);
        }
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('class', 'mirror-guide-start');
        dot.setAttribute('cx', String(round2(ax))); dot.setAttribute('cy', String(round2(ay)));
        dot.setAttribute('r', '4');
        svg.appendChild(dot);
        layer.appendChild(svg);
    }
    if (!snap) return;
    const p = document.createElement('div');
    p.className = 'snap-point snap-' + snap.kind;
    const sx = snap.x * state.zoom + state.pan.x;
    p.style.left = sx + 'px';
    p.style.top = (snap.y * state.zoom + state.pan.y) + 'px';
    if (sx > layer.clientWidth - 90) p.classList.add('flip');
    const tag = document.createElement('span');
    tag.className = 'snap-point-label';
    tag.textContent = snap.label;
    p.appendChild(tag);
    layer.appendChild(p);
}
