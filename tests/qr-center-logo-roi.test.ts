import { describe, expect, it } from 'vitest';
import { QR_DEMO_URL, qrMatrix } from '../src/qr-core';
import {
    detectQrCenterBadge, findAlignmentPattern, pickPreferredCodeIndex, rasterizeQrMatrix, resolveAutoLogoMode,
    sampleQrMatrixAnchored, timingPatternScore,
    vectorizeCenterLogoCircle, vectorizeImage, analyzePixels, DEFAULT_VECTORIZE_OPTIONS
} from '../src/qr-vectorize';

function fillRoundRect(d: Uint8ClampedArray, W: number, x0: number, y0: number, w: number, h: number, r: number, rgb: [number, number, number]): void {
    for (let y = Math.floor(y0); y < Math.ceil(y0 + h); y++) for (let x = Math.floor(x0); x < Math.ceil(x0 + w); x++) {
        if (x < 0 || x >= W || y < 0 || y >= W) continue;
        const dx = Math.abs(x + 0.5 - (x0 + w / 2)) - (w / 2 - r), dy = Math.abs(y + 0.5 - (y0 + h / 2)) - (h / 2 - r);
        if (Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) > r) continue;
        const i = (y * W + x) * 4;
        d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255;
    }
}

function fillDisc(d: Uint8ClampedArray, W: number, cx: number, cy: number, r: number, rgb: [number, number, number]): void {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(W - 1, Math.ceil(cy + r)); y++) {
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
            if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r) continue;
            const i = (y * W + x) * 4;
            d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255;
        }
    }
}

/** 构造高分辨率「黑圆角方底 + 白色双气泡（带黑色眼睛）」标徽裁剪块（模拟原图直采高清 logoRoi.data） */
function makeHiResWeChatLogoRoi(size = 192): Uint8ClampedArray {
    const d = new Uint8ClampedArray(size * size * 4).fill(255);
    const c = size / 2, half = size * 0.34;
    fillRoundRect(d, size, c - half, c - half, half * 2, half * 2, half * 0.26, [5, 5, 5]);
    // 两个白色对话气泡
    fillDisc(d, size, c - half * 0.28, c - half * 0.22, half * 0.50, [255, 255, 255]);
    fillDisc(d, size, c + half * 0.28, c + half * 0.22, half * 0.44, [255, 255, 255]);
    // 四个黑色眼睛（应作为白色层镂空透出黑底，而非独立深色图层）
    for (const [ex, ey] of [[-0.42, -0.30], [-0.14, -0.30], [0.14, 0.12], [0.42, 0.12]]) {
        fillDisc(d, size, c + half * ex, c + half * ey, half * 0.075, [5, 5, 5]);
    }
    return d;
}

describe('中心标徽 logoRoi 采样坐标与黑白图标分层修复', () => {
    it('logoRoi 的 srcX0/srcY0 为非零工作图坐标、srcW 与 width 不等时：v9 直采 logoRoi 整块内容而非越界钳制像素', () => {
        // 512×512 工作图：中心故意做成一片模糊的灰团（若错误回退工作图或越界采样则得不到纯白图标）
        const W = 512;
        const workRgba = new Uint8ClampedArray(W * W * 4).fill(255);
        for (let y = 170; y < 340; y++) for (let x = 170; x < 340; x++) {
            const i = (y * W + x) * 4;
            workRgba[i] = 120; workRgba[i + 1] = 120; workRgba[i + 2] = 120;
        }
        const roiData = makeHiResWeChatLogoRoi(192);
        // logoRoi 物理中心映射到工作图 (256, 256)，工作图内宽 150（logoRoi 像素宽度为 192，srcW≠width 且 srcX0≠0）
        const srcW = 150, srcH = 150, srcX0 = 256 - srcW / 2, srcY0 = 256 - srcH / 2;
        const logoRoi = { data: roiData, width: 192, height: 192, srcX0, srcY0, srcW, srcH };
        const meta: { logoTypeHint?: 'vector' | 'photo' } = {};
        const prims = vectorizeCenterLogoCircle(workRgba, W, W, 256, 256, 62, 1, 0, 0, false, '#ffffff', logoRoi, meta);
        expect(prims).not.toBeNull();
        const list = prims!;
        // 1) 有深色底板图元（rect 或 circle），且位置在工作中心附近（映射关系正确）
        const plate = list.find(p => {
            if (p.kind === 'rect') {
                const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
                return Math.hypot(cx - 256, cy - 256) < 8 && p.w > 70;
            }
            if (p.kind === 'circle') return Math.hypot(p.cx - 256, p.cy - 256) < 8 && p.r > 35;
            return false;
        });
        expect(plate).toBeTruthy();
        // 2) 存在纯白前景层（而非低清灰团 #c8c8c8），且白色层内部带镂空孔洞（多环保留眼睛）
        const whiteLayers = list.filter(p => p.kind === 'path' && p.fill.toLowerCase() === '#ffffff');
        expect(whiteLayers.length).toBeGreaterThanOrEqual(1);
        expect(whiteLayers.some(p => p.kind === 'path' && p.rings.length >= 3)).toBe(true);
        // 3) 不产生包裹白图标的深色晕环层 / 深灰过渡色块层（白色以外的额外图层最多极少量，且不能有大面积深灰描边环）
        const darkExtra = list.filter(p => {
            if (p === plate || p.kind !== 'path') return false;
            const hex = p.fill.toLowerCase();
            const v = parseInt(hex.slice(1, 3), 16);
            if (v > 60) return false;
            // 检查是否大环（面积 > 1500）——若有说明出现了包裹图标的大晕环
            for (const r of p.rings) {
                let a = 0;
                for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j].x * r[i].y - r[i].x * r[j].y;
                if (Math.abs(a * 0.5) > 1500) return true;
            }
            return false;
        });
        expect(darkExtra).toEqual([]);
    });

    it('蓝底 + 白图标 + 小黄星点缀：过渡色过滤不误删真实小面积品牌点缀色', () => {
        const S = 240;
        const d = new Uint8ClampedArray(S * S * 4).fill(255);
        const c = S / 2;
        fillDisc(d, S, c, c, S * 0.33, [30, 80, 200]); // 蓝圆底板
        // 白色大圆图标（左半）
        fillDisc(d, S, c - S * 0.09, c, S * 0.13, [255, 255, 255]);
        // 黄色小圆点缀（右半，面积较小但颜色独立，不在蓝-白连线上）
        fillDisc(d, S, c + S * 0.12, c - S * 0.03, S * 0.065, [250, 210, 30]);
        const meta = {};
        const prims = vectorizeCenterLogoCircle(d, S, S, c, c, S * 0.33, 1, 0, 0, false, '#ffffff', undefined, meta)!;
        expect(prims).not.toBeNull();
        const fills = prims.filter(p => typeof p.fill === 'string').map(p => (p.fill as string).toLowerCase());
        const hasYellow = fills.some(h => {
            const r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16);
            return r > 200 && g > 160 && b < 90;
        });
        expect(hasYellow).toBe(true);
        expect(fills.some(h => h === '#ffffff')).toBe(true);
    });

    it('resolveAutoLogoMode：未手动锁定时有徽章 QR 用 vector、无徽章用 none；手动锁定后不覆盖；非 QR 默认 vector', () => {
        expect(resolveAutoLogoMode(true, true, false)).toBe('vector');
        expect(resolveAutoLogoMode(true, false, false)).toBe('none');
        expect(resolveAutoLogoMode(true, true, true)).toBeNull();
        expect(resolveAutoLogoMode(false, true, false)).toBe('vector');
        expect(resolveAutoLogoMode(false, false, true)).toBeNull();
    });

    it('pickPreferredCodeIndex：海报上方文字假条形码不抢占默认目标，优先选中二维码', () => {
        expect(pickPreferredCodeIndex([{ type: 'barcode' }, { type: 'qr' }])).toBe(1);
        expect(pickPreferredCodeIndex([{ type: 'barcode' }, { type: 'wxacode' }])).toBe(1);
        expect(pickPreferredCodeIndex([{ type: 'wxacode' }, { type: 'qr' }])).toBe(1);
        expect(pickPreferredCodeIndex([{ type: 'barcode' }])).toBe(0);
        expect(pickPreferredCodeIndex([])).toBe(0);
    });

    it('合成黑底白图标 QR：detectQrCenterBadge 检出徽章后 vector 模式保留白色图标与中心保护区', () => {
        // 真实矩阵（含定位框与时序线），中心贴黑底白图标
        const m = qrMatrix(QR_DEMO_URL, 'M')!;
        const px = rasterizeQrMatrix(m, 12, 4);
        const S = px.width;
        const rgba = new Uint8ClampedArray(px.data);
        const mod = 12, pad = 4 * mod;
        // 中心黑底白图标
        const hw = mod * 3.5, cx = S / 2, cy = S / 2;
        fillRoundRect(rgba, S, cx - hw, cy - hw, hw * 2, hw * 2, 8, [5, 5, 5]);
        fillDisc(rgba, S, cx - 10, cy - 4, 16, [255, 255, 255]);
        fillDisc(rgba, S, cx + 12, cy + 6, 14, [255, 255, 255]);

        const info = analyzePixels(rgba, S, S, false);
        const hasBadge = detectQrCenterBadge(info, 0.5);
        expect(hasBadge).toBe(true);
        const mode = resolveAutoLogoMode(true, hasBadge, false)!;
        expect(mode).toBe('vector');
        const res = vectorizeImage(info, { ...DEFAULT_VECTORIZE_OPTIONS, engine: 'qr', logoMode: mode, logoRadiusPct: 11 });
        expect(res.engineUsed).toBe('qr');
        const fills = res.scene.primitives.map(p => ('fill' in p && typeof p.fill === 'string' ? p.fill.toLowerCase() : ''));
        expect(fills).toContain('#ffffff');
    });

    it('校正图形理论位置修正（N-10 步而非 N-7）：带任意亚像素/整数框偏移与中心黑底徽章时网格采样与时序线仍稳定', () => {
        // 选一个版本 ≥2（含校正图形）的真实矩阵，中心叠加黑色圆角底白图标徽章
        const m = qrMatrix('https://example.com/version2-or-higher-test', 'M')!;
        expect(m.size).toBeGreaterThanOrEqual(25);
        const N = m.size, mod = 13;
        const baseRgba = rasterizeQrMatrix(m, mod, 6 * mod);
        const S = baseRgba.width;
        // 裁出不同微偏移子图（模拟 detectAllCodesPixels 外框 1–3px 抖动）
        for (const [ox, oy] of [[0, 0], [1, 0], [2, 1], [-1, 2], [3, -1]]) {
            const W = S - 8;
            const sub = new Uint8ClampedArray(W * W * 4);
            for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
                const sx = Math.max(0, Math.min(S - 1, x + 4 + ox)), sy = Math.max(0, Math.min(S - 1, y + 4 + oy));
                for (let k = 0; k < 4; k++) sub[(y * W + x) * 4 + k] = baseRgba.data[(sy * S + sx) * 4 + k];
            }
            // 中心贴黑底白圆图标徽章
            const c = W / 2, hw = mod * 3.4;
            fillRoundRect(sub, W, c - hw, c - hw, hw * 2, hw * 2, hw * 0.25, [6, 6, 6]);
            fillDisc(sub, W, c - hw * 0.15, c, hw * 0.45, [255, 255, 255]);

            const info = analyzePixels(sub, W, W, false);
            // 用已知精确几何构造三定位中心（子图裁剪原点在 baseRgba 的 (4+ox, 4+oy)）
            const q0 = 6 * mod, span = N - 7;
            const tlCx = q0 + 3.5 * mod - (4 + ox), tlCy = q0 + 3.5 * mod - (4 + oy);
            const trCx = q0 + (N - 3.5) * mod - (4 + ox), blCy = q0 + (N - 3.5) * mod - (4 + oy);
            const mkPt = (cx: number, cy: number) => ({ cx, cy, size: 7 * mod, weight: 30, score: 0.95 });
            const anchorLike = { TL: mkPt(tlCx, tlCy), TR: mkPt(trCx, tlCy), BL: mkPt(tlCx, blCy) };
            const align = findAlignmentPattern(info.field, W, info.h, 0.5, anchorLike, N);
            expect(align).not.toBeNull();
            const ux = (trCx - tlCx) / span, uy = 0, vx = 0, vy = (blCy - tlCy) / span;
            const expX = tlCx + (N - 10) * ux + (N - 10) * vx;
            const expY = tlCy + (N - 10) * uy + (N - 10) * vy;
            const pitch = Math.hypot(ux, vy);
            // 理论偏移已修正为 N-10 模块，搜索直接命中真实校正图形中心（误差 < 0.35 模块；修复前偏 3 模块搜不到）
            expect(Math.hypot(align!.cx - expX, align!.cy - expY)).toBeLessThan(0.35 * pitch);

            const sampled = sampleQrMatrixAnchored(info, 0.5, 0);
            expect(sampled.order).toBe(N);
            expect(timingPatternScore(sampled.matrix)).toBeGreaterThan(0.85);
            expect(detectQrCenterBadge(info, 0.5)).toBe(true);
        }
    });
});
