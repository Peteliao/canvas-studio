/* 轻量 SVG 路径解析：把 M/L/H/V/C/S/Q/T/A/Z（含相对指令）转为 PDF 可用的 M/L/C/Z 路径段。
 * 供线条端点装饰（capShape）、曲线路径（curvePathD）与 CAD 标注弧线共用，纯函数无 DOM 依赖。 */

export interface PathSeg {
    op: 'M' | 'L' | 'C' | 'Z';
    x?: number; y?: number;
    x1?: number; y1?: number;
    x2?: number; y2?: number;
}

interface ArcCubic { c1x: number; c1y: number; c2x: number; c2y: number; x: number; y: number; }

function vecAngle(ux: number, uy: number, vx: number, vy: number): number {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (len < 1e-12) return 0;
    const cos = Math.max(-1, Math.min(1, dot / len));
    const a = Math.acos(cos);
    return ux * vy - uy * vx < 0 ? -a : a;
}

/** 端点参数化椭圆弧 → 若干三次贝塞尔段（每段 ≤ 90°） */
export function arcToCubics(x1: number, y1: number, rxIn: number, ryIn: number, phiDeg: number, largeArc: boolean, sweep: boolean, x2: number, y2: number): ArcCubic[] {
    let rx = Math.abs(rxIn), ry = Math.abs(ryIn);
    if (rx < 1e-9 || ry < 1e-9 || (Math.abs(x1 - x2) < 1e-12 && Math.abs(y1 - y2) < 1e-12)) {
        return [{ c1x: x1, c1y: y1, c2x: x2, c2y: y2, x: x2, y: y2 }];
    }
    const phi = phiDeg * Math.PI / 180;
    const cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
    const dx2 = (x1 - x2) / 2, dy2 = (y1 - y2) / 2;
    const x1p = cosPhi * dx2 + sinPhi * dy2;
    const y1p = -sinPhi * dx2 + cosPhi * dy2;
    const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lambda > 1) { const s = Math.sqrt(lambda); rx *= s; ry *= s; }
    const rx2 = rx * rx, ry2 = ry * ry;
    const num = rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p;
    const den = rx2 * y1p * y1p + ry2 * x1p * x1p;
    const coef = (largeArc !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, num / (den || 1)));
    const cxp = coef * (rx * y1p / ry);
    const cyp = -coef * (ry * x1p / rx);
    const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
    const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;
    const ux = (x1p - cxp) / rx, uy = (y1p - cyp) / ry;
    const vx = (-x1p - cxp) / rx, vy = (-y1p - cyp) / ry;
    const theta1 = vecAngle(1, 0, ux, uy);
    let dTheta = vecAngle(ux, uy, vx, vy);
    if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
    else if (sweep && dTheta < 0) dTheta += Math.PI * 2;
    const segs = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
    const delta = dTheta / segs;
    const k = (4 / 3) * Math.tan(delta / 4);
    const pt = (t: number): { x: number; y: number; dx: number; dy: number } => {
        const ct = Math.cos(t), st = Math.sin(t);
        const ex = rx * ct, ey = ry * st;
        const dex = -rx * st, dey = ry * ct;
        return {
            x: cx + cosPhi * ex - sinPhi * ey,
            y: cy + sinPhi * ex + cosPhi * ey,
            dx: cosPhi * dex - sinPhi * dey,
            dy: sinPhi * dex + cosPhi * dey
        };
    };
    const out: ArcCubic[] = [];
    for (let i = 0; i < segs; i++) {
        const t1 = theta1 + i * delta, t2 = t1 + delta;
        const p1 = pt(t1), p2 = pt(t2);
        const isLast = i === segs - 1;
        out.push({
            c1x: p1.x + k * p1.dx, c1y: p1.y + k * p1.dy,
            c2x: p2.x - k * p2.dx, c2y: p2.y - k * p2.dy,
            x: isLast ? x2 : p2.x, y: isLast ? y2 : p2.y
        });
    }
    return out;
}

const TOKEN_RE = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)/g;

/** 解析 SVG path d 字符串为绝对坐标路径段（M/L/C/Z） */
export function parseSvgPath(d: string): PathSeg[] {
    const tokens: { cmd?: string; num?: number }[] = [];
    let m: RegExpExecArray | null;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(d))) {
        if (m[1]) tokens.push({ cmd: m[1] });
        else tokens.push({ num: parseFloat(m[2]) });
    }
    const out: PathSeg[] = [];
    let i = 0;
    let cx = 0, cy = 0, sx = 0, sy = 0;
    let lastCmd = '';
    let lastC2x = 0, lastC2y = 0, lastQx = 0, lastQy = 0;
    let cmd = '';
    const num = (): number => {
        const t = tokens[i];
        if (!t || t.num === undefined) return 0;
        i++;
        return t.num;
    };
    const hasNum = (): boolean => i < tokens.length && tokens[i].num !== undefined;
    const quadToCubic = (qx: number, qy: number, x: number, y: number): void => {
        const c1x = cx + (2 / 3) * (qx - cx), c1y = cy + (2 / 3) * (qy - cy);
        const c2x = x + (2 / 3) * (qx - x), c2y = y + (2 / 3) * (qy - y);
        out.push({ op: 'C', x1: c1x, y1: c1y, x2: c2x, y2: c2y, x, y });
        cx = x; cy = y; lastQx = qx; lastQy = qy;
    };
    while (i < tokens.length) {
        const t = tokens[i];
        if (t.cmd) { cmd = t.cmd; i++; }
        else if (!cmd) { i++; continue; }
        const rel = cmd === cmd.toLowerCase();
        const C = cmd.toUpperCase();
        if (C !== 'Z' && !hasNum()) continue;
        const ox = rel ? cx : 0, oy = rel ? cy : 0;
        switch (C) {
            case 'M': {
                const x = num() + ox, y = num() + oy;
                out.push({ op: 'M', x, y });
                cx = sx = x; cy = sy = y;
                lastCmd = 'M';
                cmd = rel ? 'l' : 'L';
                break;
            }
            case 'L': {
                const x = num() + ox, y = num() + oy;
                out.push({ op: 'L', x, y });
                cx = x; cy = y; lastCmd = 'L';
                break;
            }
            case 'H': {
                const x = num() + ox;
                out.push({ op: 'L', x, y: cy });
                cx = x; lastCmd = 'L';
                break;
            }
            case 'V': {
                const y = num() + oy;
                out.push({ op: 'L', x: cx, y });
                cy = y; lastCmd = 'L';
                break;
            }
            case 'C': {
                const x1 = num() + ox, y1 = num() + oy, x2 = num() + ox, y2 = num() + oy, x = num() + ox, y = num() + oy;
                out.push({ op: 'C', x1, y1, x2, y2, x, y });
                cx = x; cy = y; lastC2x = x2; lastC2y = y2; lastCmd = 'C';
                break;
            }
            case 'S': {
                const x2 = num() + ox, y2 = num() + oy, x = num() + ox, y = num() + oy;
                const x1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * cx - lastC2x : cx;
                const y1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * cy - lastC2y : cy;
                out.push({ op: 'C', x1, y1, x2, y2, x, y });
                cx = x; cy = y; lastC2x = x2; lastC2y = y2; lastCmd = 'C';
                break;
            }
            case 'Q': {
                const qx = num() + ox, qy = num() + oy, x = num() + ox, y = num() + oy;
                quadToCubic(qx, qy, x, y);
                lastCmd = 'Q';
                break;
            }
            case 'T': {
                const x = num() + ox, y = num() + oy;
                const qx = lastCmd === 'Q' || lastCmd === 'T' ? 2 * cx - lastQx : cx;
                const qy = lastCmd === 'Q' || lastCmd === 'T' ? 2 * cy - lastQy : cy;
                quadToCubic(qx, qy, x, y);
                lastCmd = 'Q';
                break;
            }
            case 'A': {
                const rx = num(), ry = num(), rot = num(), large = num() !== 0, sweep = num() !== 0;
                const x = num() + ox, y = num() + oy;
                const cubics = arcToCubics(cx, cy, rx, ry, rot, large, sweep, x, y);
                for (const c of cubics) out.push({ op: 'C', x1: c.c1x, y1: c.c1y, x2: c.c2x, y2: c.c2y, x: c.x, y: c.y });
                cx = x; cy = y; lastCmd = 'A';
                break;
            }
            case 'Z': {
                out.push({ op: 'Z' });
                cx = sx; cy = sy; lastCmd = 'Z';
                break;
            }
            default:
                i++;
                break;
        }
    }
    return out;
}
