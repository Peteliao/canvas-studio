/* 二维码：模块矩阵、4-连通域轮廓拆块、矢量场景描述与 SVG 生成（纯函数，无 DOM 依赖） */
import qrcode from 'qrcode-generator';

export type QrEcLevel = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix { size: number; cells: boolean[][]; }

export const QR_MAX_TEXT = 1500;
/** 二维码示例统一使用项目测试地址，便于扫码直达 */
export const QR_DEMO_URL = 'https://peteliao.github.io/canvas-studio/';

export function qrMatrix(text: string, ec: QrEcLevel = 'M'): QrMatrix | null {
    const value = (text || '').trim();
    if (!value || value.length > QR_MAX_TEXT) return null;
    try {
        const qr = qrcode(0, ec);
        qr.addData(value);
        qr.make();
        const size = qr.getModuleCount();
        const cells: boolean[][] = [];
        for (let r = 0; r < size; r++) {
            const row: boolean[] = [];
            for (let c = 0; c < size; c++) row.push(qr.isDark(r, c));
            cells.push(row);
        }
        return { size, cells };
    } catch { return null; }
}

/** 深色模块合并为单条路径，减少节点数量 */
export function qrPathData(m: QrMatrix): string {
    const parts: string[] = [];
    for (let r = 0; r < m.size; r++) {
        let c = 0;
        while (c < m.size) {
            if (!m.cells[r][c]) { c++; continue; }
            let end = c;
            while (end + 1 < m.size && m.cells[r][end + 1]) end++;
            parts.push(`M${c} ${r}h${end - c + 1}v1h-${end - c + 1}z`);
            c = end + 1;
        }
    }
    return parts.join('');
}

export function qrSvgMarkup(m: QrMatrix, color = '#1c2230', margin = 2): string {
    const pad = Math.max(0, Math.round(margin));
    const box = m.size + pad * 2;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" shape-rendering="crispEdges">` +
        `<rect width="${box}" height="${box}" fill="#ffffff"/>` +
        `<g transform="translate(${pad} ${pad})"><path fill="${color}" d="${qrPathData(m)}"/></g></svg>`;
}

export function qrSvgDataURL(m: QrMatrix, color = '#1c2230', margin = 2): string {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qrSvgMarkup(m, color, margin));
}

/* =========================================================================
 * 一、4-连通域分组与正交网格边界追踪（外环 / 孔洞环分离）
 * 坐标约定：[c, r] = [x, y]，格子 (c, r) 覆盖 [c, c+1] × [r, r+1]，y 向下为正。
 * ========================================================================= */

export type GridCell = [number, number];

/** 按 4-邻接（上下左右共享边）拆分深色模块；斜角仅顶点相接的模块属于不同连通域 */
export function matrixConnectedComponents(grid: readonly (readonly boolean[])[]): GridCell[][] {
    const h = grid.length;
    const w = h ? grid[0].length : 0;
    if (!w || !h) return [];
    const visited = new Uint8Array(w * h);
    const comps: GridCell[][] = [];
    for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
            const start = r * w + c;
            if (!grid[r][c] || visited[start]) continue;
            visited[start] = 1;
            const stack: number[] = [start];
            const cells: GridCell[] = [];
            while (stack.length) {
                const idx = stack.pop()!;
                const x = idx % w, y = (idx - x) / w;
                cells.push([x, y]);
                if (x > 0 && grid[y][x - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; stack.push(idx - 1); }
                if (x < w - 1 && grid[y][x + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; stack.push(idx + 1); }
                if (y > 0 && grid[y - 1][x] && !visited[idx - w]) { visited[idx - w] = 1; stack.push(idx - w); }
                if (y < h - 1 && grid[y + 1][x] && !visited[idx + w]) { visited[idx + w] = 1; stack.push(idx + w); }
            }
            comps.push(cells);
        }
    }
    return comps;
}

export function qrConnectedComponents(m: QrMatrix): GridCell[][] {
    return matrixConnectedComponents(m.cells);
}

export interface QrBlockContour {
    /** 外环（不重复起点，y 向下坐标系顺时针，正面积） */
    outer: GridCell[];
    /** 孔洞环（逆时针，负面积） */
    holes: GridCell[][];
    /** 外环网格面积 */
    area: number;
}

interface DirectedEdge { from: number; to: number; dir: number; }

function ringArea(ring: readonly GridCell[]): number {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    }
    return a / 2;
}

/** 去掉闭合正交环上的共线中间顶点（首尾相接处同样检查） */
function simplifyCollinear(ring: GridCell[]): GridCell[] {
    const pts = ring.filter((p, i) => {
        const prev = ring[(i - 1 + ring.length) % ring.length];
        return p[0] !== prev[0] || p[1] !== prev[1];
    });
    if (pts.length <= 3) return pts;
    const out: GridCell[] = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
        const prev = pts[(i - 1 + n) % n], cur = pts[i], next = pts[(i + 1) % n];
        const cross = (cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]);
        if (cross !== 0) out.push(cur);
    }
    return out.length >= 4 ? out : pts;
}

export function pointInRing(px: number, py: number, ring: readonly GridCell[]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

/**
 * 对一组同属一个 4-连通域的格子做精确正交边界追踪。
 * 采用「深色在右手侧 + 交点优先右转」规则：对角顶点处两个仅角接触的轮廓各自闭合，绝不跨对角粘连。
 */
export function traceComponentRings(cells: readonly GridCell[], gridStride: number): QrBlockContour[] {
    if (!cells.length) return [];
    const cellSet = new Set<number>();
    let maxC = 0, maxR = 0;
    for (const [c, r] of cells) { cellSet.add(r * gridStride + c); if (c > maxC) maxC = c; if (r > maxR) maxR = r; }
    const stride = Math.max(gridStride, maxC + 2, maxR + 2);
    const vKey = (x: number, y: number): number => y * stride + x;
    const adj = new Map<number, DirectedEdge[]>();
    const allEdges: DirectedEdge[] = [];
    const addEdge = (fx: number, fy: number, tx: number, ty: number, dir: number): void => {
        const e: DirectedEdge = { from: vKey(fx, fy), to: vKey(tx, ty), dir };
        allEdges.push(e);
        let list = adj.get(e.from);
        if (!list) { list = []; adj.set(e.from, list); }
        list.push(e);
    };

    for (const [c, r] of cells) {
        if (!cellSet.has(r * gridStride + c)) continue;
        if (!cellSet.has((r - 1) * gridStride + c)) addEdge(c, r, c + 1, r, 0);         // 上边：左→右
        if (!cellSet.has(r * gridStride + c + 1)) addEdge(c + 1, r, c + 1, r + 1, 1);   // 右边：上→下
        if (!cellSet.has((r + 1) * gridStride + c)) addEdge(c + 1, r + 1, c, r + 1, 2); // 下边：右→左
        if (!cellSet.has(r * gridStride + c - 1)) addEdge(c, r + 1, c, r, 3);           // 左边：下→上
    }

    const visited = new Set<DirectedEdge>();
    const rawRings: { ring: GridCell[]; area: number }[] = [];
    for (const startEdge of allEdges) {
        if (visited.has(startEdge)) continue;
        const ring: GridCell[] = [];
        let curr: DirectedEdge = startEdge;
        let guard = 0;
        while (guard++ < 200000) {
            visited.add(curr);
            const fx = curr.from % stride, fy = (curr.from - fx) / stride;
            ring.push([fx, fy]);
            const candidates = (adj.get(curr.to) || []).filter(e => !visited.has(e));
            if (!candidates.length) break;
            // 右手规则：优先右转(turn=1)，其次直行(turn=0)，再次左转(turn=3)，最后掉头(turn=2)
            const rank = (turn: number): number => turn === 1 ? 0 : turn === 0 ? 1 : turn === 3 ? 2 : 3;
            let best = candidates[0], bestRank = 99;
            for (const cand of candidates) {
                const turn = (cand.dir - curr.dir + 4) % 4;
                const rk = rank(turn);
                if (rk < bestRank) { best = cand; bestRank = rk; }
            }
            if (best === startEdge || best.from === startEdge.from) break; // 回到起始顶点，闭合
            curr = best;
        }
        const clean = simplifyCollinear(ring);
        if (clean.length >= 4) {
            const area = ringArea(clean);
            if (Math.abs(area) >= 1) rawRings.push({ ring: clean, area });
        }
    }

    const outers = rawRings.filter(r => r.area > 0).sort((a, b) => a.area - b.area);
    const holes = rawRings.filter(r => r.area < 0);
    const blocks: QrBlockContour[] = outers.map(o => ({ outer: o.ring, holes: [], area: o.area }));
    for (const h of holes) {
        const mx = (h.ring[0][0] + h.ring[1][0]) / 2, my = (h.ring[0][1] + h.ring[1][1]) / 2;
        // 探针：孔洞边界外侧紧邻深色区（不属于孔洞环本身），且位于某外环内部
        const probes: GridCell[] = [[mx + 0.05, my], [mx - 0.05, my], [mx, my + 0.05], [mx, my - 0.05], [mx, my]];
        let target: QrBlockContour | null = null;
        for (const b of blocks) {
            if (probes.some(([px, py]) => pointInRing(px, py, b.outer) && !pointInRing(px, py, h.ring))) {
                if (!target || b.area < target.area) target = b;
            }
        }
        if (target) target.holes.push(h.ring);
        else {
            const rev = h.ring.slice().reverse();
            blocks.push({ outer: rev, holes: [], area: Math.abs(h.area) });
        }
    }
    return blocks.sort((a, b) => b.area - a.area);
}

/** 对整张布尔矩阵按 4-连通域拆块并提取精确轮廓（外环 + 孔洞） */
export function matrixBlockContours(grid: readonly (readonly boolean[])[]): QrBlockContour[] {
    const h = grid.length, w = h ? grid[0].length : 0;
    const out: QrBlockContour[] = [];
    for (const comp of matrixConnectedComponents(grid)) out.push(...traceComponentRings(comp, Math.max(w, h) + 2));
    return out.sort((a, b) => b.area - a.area);
}

export function qrBlockContours(m: QrMatrix): QrBlockContour[] {
    return matrixBlockContours(m.cells);
}

/* =========================================================================
 * 二、跨平台矢量场景描述：同一份几何同时用于原生元素、SVG 与高清 PNG 导出
 * ========================================================================= */

export interface QrPathNode {
    x: number; y: number;
    /** 入柄绝对坐标（缺省或贴近锚点 = 直线） */
    ix?: number; iy?: number;
    /** 出柄绝对坐标 */
    ox?: number; oy?: number;
    /** 节点类型：cusp 硬角点（G1 不连续）/ smooth 平滑连续点，透传至原生 CurveNode.t */
    nodeType?: 'cusp' | 'smooth';
}

/** 线性渐变填充：坐标为相对元素包围盒的 0–1（对应 SVG objectBoundingBox），与原生 linear 填充互转 */
export interface QrLinearGradient {
    x1: number; y1: number; x2: number; y2: number;
    stops: { color: string; pos: number }[];
}

/** 径向渐变填充：坐标相对元素包围盒 0–1（对应 SVG objectBoundingBox），与原生 radial 填充互转 */
export interface QrRadialGradient {
    cx: number; cy: number; r: number;
    stops: { color: string; pos: number }[];
}

export type QrFill = string | 'none' | QrLinearGradient | QrRadialGradient;

export type QrPrimitive =
    | { kind: 'rect'; x: number; y: number; w: number; h: number; radius?: number; rotation?: number; fill?: QrFill; stroke?: string; strokeWidth?: number }
    | { kind: 'circle'; cx: number; cy: number; r: number; fill?: QrFill; stroke?: string; strokeWidth?: number }
    | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; strokeWidth: number; color?: string }
    | { kind: 'path'; rings: QrPathNode[][]; fill?: QrFill; fillRule?: 'evenodd' | 'nonzero' }
    /** 开放描边路径：弯曲胶囊 / C 字弧 / S 曲线等（三次贝塞尔节点链，圆头端点） */
    | { kind: 'strokePath'; nodes: QrPathNode[]; strokeWidth: number; color?: string; arc?: { cx: number; cy: number; r: number; a0: number; sweep: number } }
    | { kind: 'image'; href: string; x: number; y: number; w: number; h: number; round?: boolean }
    /** HRI 人类可读数字等原生可编辑文本（x/y 为基线定位点） */
    | { kind: 'text'; text: string; x: number; y: number; fontSize: number; fontFamily?: string; textAlign?: 'left' | 'center' | 'right'; fill?: QrFill; letterSpacing?: number };

export function isQrGradient(fill: QrFill | undefined): fill is QrLinearGradient | QrRadialGradient {
    return !!fill && typeof fill === 'object' && Array.isArray(fill.stops);
}

export function isQrRadialGradient(fill: QrFill | undefined): fill is QrRadialGradient {
    return isQrGradient(fill) && 'cx' in fill;
}

export interface QrVectorScene {
    width: number;
    height: number;
    color: string;
    transparent: boolean;
    bgColor: string;
    bgRadius: number;
    bgEnabled: boolean;
    /** 从底到顶排列的前景图元（不含背景底板） */
    primitives: QrPrimitive[];
}

/** blocks 标准连通块 / rounded 圆角方块 / dots 圆点矩阵 / liquid 液态连通圆角（直边相连、仅外凸角圆角，零描边） */
export type QrModuleStyle = 'blocks' | 'rounded' | 'dots' | 'liquid';

const f = (n: number): string => String(Number(n.toFixed(3)));
const esc = (s: string): string => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function ringPathD(ring: readonly QrPathNode[]): string {
    const n = ring.length;
    if (n < 2) return '';
    const p0 = ring[0];
    const parts: string[] = [`M${f(p0.x)} ${f(p0.y)}`];
    for (let i = 1; i <= n; i++) {
        const prev = ring[i - 1], next = ring[i % n];
        const prevOutX = prev.ox !== undefined ? prev.ox : prev.x, prevOutY = prev.oy !== undefined ? prev.oy : prev.y;
        const nextInX = next.ix !== undefined ? next.ix : next.x, nextInY = next.iy !== undefined ? next.iy : next.y;
        if (Math.abs(prevOutX - prev.x) >= 1e-6 || Math.abs(prevOutY - prev.y) >= 1e-6 ||
            Math.abs(nextInX - next.x) >= 1e-6 || Math.abs(nextInY - next.y) >= 1e-6) {
            parts.push(`C${f(prevOutX)} ${f(prevOutY)},${f(nextInX)} ${f(nextInY)},${f(next.x)} ${f(next.y)}`);
        } else {
            parts.push(`L${f(next.x)} ${f(next.y)}`);
        }
    }
    return parts.join('') + 'Z';
}

export function ringsToPathD(rings: readonly (readonly QrPathNode[])[]): string {
    return rings.map(ringPathD).filter(Boolean).join('');
}

/** 开放路径 d（不闭合，用于弯曲胶囊 / C 弧 / S 曲线描边） */
export function openPathD(nodes: readonly QrPathNode[]): string {
    const n = nodes.length;
    if (n < 2) return '';
    const parts: string[] = [`M${f(nodes[0].x)} ${f(nodes[0].y)}`];
    for (let i = 1; i < n; i++) {
        const prev = nodes[i - 1], next = nodes[i];
        const prevOutX = prev.ox !== undefined ? prev.ox : prev.x, prevOutY = prev.oy !== undefined ? prev.oy : prev.y;
        const nextInX = next.ix !== undefined ? next.ix : next.x, nextInY = next.iy !== undefined ? next.iy : next.y;
        if (Math.abs(prevOutX - prev.x) >= 1e-6 || Math.abs(prevOutY - prev.y) >= 1e-6 ||
            Math.abs(nextInX - next.x) >= 1e-6 || Math.abs(nextInY - next.y) >= 1e-6) {
            parts.push(`C${f(prevOutX)} ${f(prevOutY)},${f(nextInX)} ${f(nextInY)},${f(next.x)} ${f(next.y)}`);
        } else {
            parts.push(`L${f(next.x)} ${f(next.y)}`);
        }
    }
    return parts.join('');
}

/** 同一场景会同时渲染到矢量预览、滑块对比、SVG 源码等多个 DOM 容器，渐变/裁剪 ID 必须全局唯一，否则 url(#id) 会解析到隐藏容器里的定义 */
let qrSvgDefSeq = 0;

function primFill(p: { fill?: QrFill }, fallback: string, defsOut?: string[]): { attr: string; defs: string } {
    if (p.fill === 'none') return { attr: 'none', defs: '' };
    if (isQrGradient(p.fill)) {
        const g = p.fill;
        const id = `qrgrad_${++qrSvgDefSeq}`;
        const stops = g.stops.map(s => `<stop offset="${f(s.pos * 100)}%" stop-color="${esc(s.color)}"/>`).join('');
        const def = isQrRadialGradient(g)
            ? `<radialGradient id="${id}" cx="${f(g.cx * 100)}%" cy="${f(g.cy * 100)}%" r="${f(g.r * 100)}%">${stops}</radialGradient>`
            : `<linearGradient id="${id}" x1="${f(g.x1 * 100)}%" y1="${f(g.y1 * 100)}%" x2="${f(g.x2 * 100)}%" y2="${f(g.y2 * 100)}%">${stops}</linearGradient>`;
        if (defsOut) { defsOut.push(def); return { attr: `url(#${id})`, defs: '' }; }
        return { attr: `url(#${id})`, defs: `<defs>${def}</defs>` };
    }
    return { attr: esc(p.fill || fallback), defs: '' };
}

/** defsOut 传入时把所有渐变 / clipPath 定义收集到顶层数组，元素自身不再内嵌 <defs>（兼容 CorelDRAW / Illustrator / CAD） */
export function primitiveToSvg(p: QrPrimitive, color: string, defsOut?: string[]): string {
    const inline = (defs: string): string => (defsOut ? '' : defs);
    switch (p.kind) {
        case 'rect': {
            const { attr: fill, defs } = primFill(p, color, defsOut);
            const st = p.stroke && p.strokeWidth ? ` stroke="${esc(p.stroke)}" stroke-width="${f(p.strokeWidth)}"` : '';
            // 跨软件兼容：圆角同时显式输出 rx 与 ry
            const r = p.radius ? f(Math.min(p.radius, p.w / 2, p.h / 2)) : '';
            const rx = r ? ` rx="${r}" ry="${r}"` : '';
            const rot = p.rotation ? ` transform="rotate(${f(p.rotation)} ${f(p.x + p.w / 2)} ${f(p.y + p.h / 2)})"` : '';
            return `${inline(defs)}<rect x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}"${rx} fill="${fill}"${st}${rot}/>`;
        }
        case 'circle': {
            const { attr: fill, defs } = primFill(p, color, defsOut);
            const st = p.stroke && p.strokeWidth ? ` stroke="${esc(p.stroke)}" stroke-width="${f(p.strokeWidth)}"` : '';
            return `${inline(defs)}<circle cx="${f(p.cx)}" cy="${f(p.cy)}" r="${f(p.r)}" fill="${fill}"${st}/>`;
        }
        case 'line':
            return `<line x1="${f(p.x1)}" y1="${f(p.y1)}" x2="${f(p.x2)}" y2="${f(p.y2)}" fill="none" stroke="${esc(p.color || color)}" stroke-width="${f(p.strokeWidth)}" stroke-linecap="round"/>`;
        case 'path': {
            const { attr: fill, defs } = primFill(p, color, defsOut);
            return `${inline(defs)}<path d="${ringsToPathD(p.rings)}" fill="${fill}" fill-rule="${p.fillRule || 'evenodd'}"/>`;
        }
        case 'strokePath':
            return `<path d="${openPathD(p.nodes)}" fill="none" stroke="${esc(p.color || color)}" stroke-width="${f(p.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`;
        case 'image': {
            const cx = p.x + p.w / 2, cy = p.y + p.h / 2, r = Math.min(p.w, p.h) / 2;
            const cid = `lc_${++qrSvgDefSeq}_${Math.round(cx * 100)}_${Math.round(cy * 100)}_${Math.round(r * 100)}`;
            if (p.round) {
                const def = `<clipPath id="${cid}"><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}"/></clipPath>`;
                if (defsOut) defsOut.push(def);
                return `<image x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}" preserveAspectRatio="xMidYMid slice" href="${esc(p.href)}" clip-path="url(#${cid})"/>`;
            }
            return `<image x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}" preserveAspectRatio="xMidYMid slice" href="${esc(p.href)}"/>`;
        }
        case 'text': {
            const { attr: fill, defs } = primFill(p, color, defsOut);
            const anchor = p.textAlign === 'left' ? 'start' : p.textAlign === 'right' ? 'end' : 'middle';
            const family = esc(p.fontFamily || 'OCR-B, "Courier New", monospace');
            const ls = p.letterSpacing ? ` letter-spacing="${f(p.letterSpacing)}"` : '';
            return `${inline(defs)}<text x="${f(p.x)}" y="${f(p.y)}" font-family="${family}" font-size="${f(p.fontSize)}" text-anchor="${anchor}" fill="${fill}"${ls}>${esc(p.text)}</text>`;
        }
    }
}

/** 输出纯净 SVG（不含任何调试参考线），所有 <defs> 汇总为根节点下唯一一个顶层 <defs> */
export function qrSceneToSvg(scene: QrVectorScene): string {
    const defs: string[] = [];
    const body = scene.primitives.map(p => primitiveToSvg(p, scene.color, defs)).join('');
    const defsMarkup = defs.length ? `<defs>${defs.join('')}</defs>` : '';
    const bg = scene.bgEnabled
        ? `<rect width="${f(scene.width)}" height="${f(scene.height)}"${scene.bgRadius ? ` rx="${f(scene.bgRadius)}" ry="${f(scene.bgRadius)}"` : ''} fill="${esc(scene.bgColor)}"/>`
        : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(scene.width)} ${f(scene.height)}" width="${f(scene.width)}" height="${f(scene.height)}">${defsMarkup}${bg}${body}</svg>`;
}

/** 导出下载用：补充 XML 声明（CorelDRAW / Illustrator / CAD 直接打开更规范） */
export function withXmlDeclaration(svg: string): string {
    return svg.startsWith('<?xml') ? svg : '<?xml version="1.0" encoding="UTF-8"?>\n' + svg;
}

export const isFinderCell = (r: number, c: number, n: number): boolean =>
    (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

const rectRing = (x0: number, y0: number, x1: number, y1: number): QrPathNode[] => [
    { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }
];
/** 逆绕向（外顺内逆）：配合 fill-rule="nonzero" 挖出 5×5 孔洞，同时 evenodd 渲染亦正确 */
const rectRingRev = (x0: number, y0: number, x1: number, y1: number): QrPathNode[] => [
    { x: x0, y: y0 }, { x: x0, y: y1 }, { x: x1, y: y1 }, { x: x1, y: y0 }
];

const BEZIER_KAPPA = 0.5522847498307936;
const reverseRing = (ring: QrPathNode[]): QrPathNode[] =>
    ring.slice().reverse().map(n => ({ ...n, ix: n.ox, iy: n.oy, ox: n.ix, oy: n.iy }));

/** 圆角矩形闭合环（顺时针；rev=true 逆绕向用于挖孔），4 角均为三次贝塞尔 */
export function roundedRectRing(x0: number, y0: number, x1: number, y1: number, r: number, rev = false): QrPathNode[] {
    const rad = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2));
    if (rad < 1e-4) {
        const square = rectRing(x0, y0, x1, y1);
        return rev ? reverseRing(square) : square;
    }
    const k = rad * BEZIER_KAPPA;
    const ring: QrPathNode[] = [
        { x: x0 + rad, y: y0, ix: x0 + rad - k, iy: y0, ox: x0 + rad, oy: y0 },
        { x: x1 - rad, y: y0, ix: x1 - rad, iy: y0, ox: x1 - rad + k, oy: y0 },
        { x: x1, y: y0 + rad, ix: x1, iy: y0 + rad - k, ox: x1, oy: y0 + rad + k },
        { x: x1, y: y1 - rad, ix: x1, iy: y1 - rad - k, ox: x1, oy: y1 - rad + k },
        { x: x1 - rad, y: y1, ix: x1 - rad + k, iy: y1, ox: x1 - rad, oy: y1 },
        { x: x0 + rad, y: y1, ix: x0 + rad, iy: y1, ox: x0 + rad - k, oy: y1 },
        { x: x0, y: y1 - rad, ix: x0, iy: y1 - rad + k, ox: x0, oy: y1 - rad - k },
        { x: x0, y: y0 + rad, ix: x0, iy: y0 + rad + k, ox: x0, oy: y0 + rad - k }
    ];
    return rev ? reverseRing(ring) : ring;
}

/** 4 节点三次贝塞尔正圆闭合环（顺时针；rev=true 逆绕向用于挖孔） */
export function circleRing(cx: number, cy: number, r: number, rev = false): QrPathNode[] {
    const k = r * BEZIER_KAPPA;
    const ring: QrPathNode[] = [
        { x: cx, y: cy - r, ix: cx - k, iy: cy - r, ox: cx + k, oy: cy - r },
        { x: cx + r, y: cy, ix: cx + r, iy: cy - k, ox: cx + r, oy: cy + k },
        { x: cx, y: cy + r, ix: cx + k, iy: cy + r, ox: cx - k, oy: cy + r },
        { x: cx - r, y: cy, ix: cx - r, iy: cy + k, ox: cx - r, oy: cy - k }
    ];
    return rev ? reverseRing(ring) : ring;
}

/**
 * 标准 7×7 回字定位框（外框与中心芯各自独立，解组后可分别编辑）：
 * - blocks：外顺内逆绕向纯填充 fill-rule="nonzero" 复合路径（外 7×7 − 内 5×5 孔洞；芯 3×3），无描边，
 *   CorelDRAW / Illustrator / CAD 完全兼容，且原生 evenodd 曲线渲染等价正确；
 * - rounded / dots：纯填充带圆角孔洞闭合曲线（外 7×7 圆角外框 − 内 5×5 圆角孔洞），
 *   零描边避免缩放时线宽不变导致定位环相对变粗，CorelDRAW / Illustrator 兼容。
 */
export function finderPrimitives(qx0: number, qy0: number, n: number, modPx: number, style: QrModuleStyle, color: string): QrPrimitive[] {
    const corners: GridCell[] = [[0, 0], [n - 7, 0], [0, n - 7]];
    const out: QrPrimitive[] = [];
    for (const [c0, r0] of corners) {
        const ox = qx0 + c0 * modPx, oy = qy0 + r0 * modPx;
        const m = modPx;
        if (style === 'blocks') {
            out.push({
                kind: 'path',
                rings: [
                    rectRing(ox, oy, ox + 7 * m, oy + 7 * m),
                    rectRingRev(ox + m, oy + m, ox + 6 * m, oy + 6 * m)
                ],
                fill: color,
                fillRule: 'nonzero'
            });
            out.push({
                kind: 'path',
                rings: [rectRing(ox + 2 * m, oy + 2 * m, ox + 5 * m, oy + 5 * m)],
                fill: color
            });
            continue;
        }
        const outerRx = m * (style === 'dots' ? 1.8 : 0.95);
        const holeRx = Math.max(0, outerRx - m * 0.5);
        const innerRx = m * (style === 'dots' ? 0.9 : 0.45);
        out.push({
            kind: 'path',
            rings: [
                roundedRectRing(ox, oy, ox + 7 * m, oy + 7 * m, outerRx),
                roundedRectRing(ox + m, oy + m, ox + 6 * m, oy + 6 * m, holeRx, true)
            ],
            fill: color,
            fillRule: 'evenodd'
        });
        out.push({
            kind: 'rect',
            x: ox + 2 * m,
            y: oy + 2 * m,
            w: m * 3,
            h: m * 3,
            radius: innerRx,
            fill: color
        });
    }
    return out;
}

export interface QrGenerateOptions {
    text: string;
    ec?: QrEcLevel;
    style?: QrModuleStyle;
    color?: string;
    transparent?: boolean;
    bgColor?: string;
    /** 留白像素（基于 512 输出边长的 SVG 坐标） */
    margin?: number;
    size?: number;
    /** 圆角方块圆角比例（0–0.5），默认 0.3 */
    roundedRadius?: number;
    /** 圆角/圆点模块占格比例（0.5–1.0），默认 0.92 / 0.88 */
    dotScale?: number;
    /** 定位框样式与码点样式解耦：auto 跟随 style，也可单独指定 */
    finderStyle?: 'auto' | QrModuleStyle;
    /** 是否独立重绘 3 个标准回字定位框（开启后定位区不随模块/连通块生成） */
    redrawFinders?: boolean;
}

export interface QrGenerateResult {
    scene: QrVectorScene;
    matrix: QrMatrix;
    /** 4-连通域拆块后的独立块数 */
    componentCount: number;
    detail: string;
}

/** 生成二维码矢量场景：blocks 为 4-连通域独立块（含孔洞），rounded/dots 为独立圆角块/圆点 */
export function buildQrScene(opts: QrGenerateOptions): QrGenerateResult | null {
    const matrix = qrMatrix(opts.text, opts.ec || 'M');
    if (!matrix) return null;
    const size = 512;
    const margin = Math.max(0, Math.min(size * 0.25, Number.isFinite(opts.margin) ? Number(opts.margin) : 24));
    const inner = size - margin * 2;
    const modPx = inner / matrix.size;
    const style = opts.style || 'blocks';
    const color = opts.color || '#1c2230';
    const transparent = !!opts.transparent;
    const bgColor = opts.bgColor || '#ffffff';
    const redraw = !!opts.redrawFinders;
    const finderStyle: QrModuleStyle = !opts.finderStyle || opts.finderStyle === 'auto' ? style : opts.finderStyle;
    const primitives: QrPrimitive[] = [];

    if (style === 'blocks') {
        // 未开启重绘定位框：全矩阵 4-连通块（3 个回字外框 + 3 个中心芯 + 数据岛各自成块）
        const work: boolean[][] = redraw
            ? matrix.cells.map((row, r) => row.map((v, c) => v && !isFinderCell(r, c, matrix.size)))
            : matrix.cells;
        const contours = matrixBlockContours(work);
        for (const block of contours) {
            const rings: QrPathNode[][] = [block.outer, ...block.holes].map(ring =>
                ring.map(([gx, gy]) => ({ x: margin + gx * modPx, y: margin + gy * modPx }))
            );
            primitives.push({ kind: 'path', rings, fill: color });
        }
        if (redraw) primitives.push(...finderPrimitives(margin, margin, matrix.size, modPx, finderStyle, color));
        const detail = `标准连通块 · ${contours.length} 个独立矢量块 · 模块 ${matrix.size}×${matrix.size}`;
        return {
            scene: { width: size, height: size, color, transparent, bgColor, bgRadius: 0, bgEnabled: !transparent, primitives },
            matrix, componentCount: contours.length, detail
        };
    }

    const ratio = Math.max(0.5, Math.min(1, opts.dotScale ?? (style === 'dots' ? 0.88 : 0.92)));
    let moduleCount = 0;
    for (let r = 0; r < matrix.size; r++) {
        for (let c = 0; c < matrix.size; c++) {
            if (!matrix.cells[r][c]) continue;
            if (redraw && isFinderCell(r, c, matrix.size)) continue;
            const px = margin + c * modPx, py = margin + r * modPx;
            if (style === 'rounded') {
                const pad = (1 - ratio) * modPx * 0.5, w = modPx * ratio;
                primitives.push({ kind: 'rect', x: px + pad, y: py + pad, w, h: w, radius: w * (opts.roundedRadius ?? 0.3), fill: color });
            } else {
                primitives.push({ kind: 'circle', cx: px + modPx / 2, cy: py + modPx / 2, r: (modPx * ratio) / 2, fill: color });
            }
            moduleCount++;
        }
    }
    if (redraw) primitives.push(...finderPrimitives(margin, margin, matrix.size, modPx, finderStyle, color));
    const label = style === 'rounded' ? '圆角方块' : '圆点矩阵';
    return {
        scene: { width: size, height: size, color, transparent, bgColor, bgRadius: 0, bgEnabled: !transparent, primitives },
        matrix,
        componentCount: moduleCount + (redraw ? 6 : 0),
        detail: `${label} · 模块 ${matrix.size}×${matrix.size} · 图元 ${primitives.length}`
    };
}
