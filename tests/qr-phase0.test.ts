import { describe, expect, it } from 'vitest';
import { buildQrScene, circleRing, qrMatrix, qrSceneToSvg } from '../src/qr-core';
import {
    analyzePixels, buildWeChatSNodes, detectAllCodesPixels, knockoutCircleWithStroke,
    normalizeRingsWinding, rasterizeQrMatrix, sampleQrMatrixAnchored, selectRightAngleLocatorTriplet,
    signedAreaNodes, vectorizeImage
} from '../src/qr-vectorize';

describe('Phase 0：反相识别 / 定位环排序 / 分隔符 / 绕向 / defs 汇总', () => {
    it('反相白底黑码 ⇄ 黑底白码：analyzePixels 极性反转且多码扫描双极性可检出', () => {
        const m = qrMatrix('https://example.com/invert-test', 'M')!;
        const normal = rasterizeQrMatrix(m, 10, 24, '#ffffff', '#000000'); // 黑底白码
        const aFalse = analyzePixels(normal.data, normal.width, normal.height, false);
        const aTrue = analyzePixels(normal.data, normal.width, normal.height, true);
        // 左上 finder 外框左上角 (x=24+3, y=24+3) 的墨量（黑底白码时白模块为正前景）
        const outerIdx = (24 + 3) * normal.width + (24 + 3);
        expect(aFalse.field[outerIdx]).toBeGreaterThan(0.5);
        expect(aTrue.field[outerIdx]).toBeLessThan(0.5);
        const detFalse = detectAllCodesPixels(normal.data, normal.width, normal.height, { invert: false });
        const detTrue = detectAllCodesPixels(normal.data, normal.width, normal.height, { invert: true });
        expect(detFalse.length + detTrue.length).toBeGreaterThan(0);
    });

    it('额外干扰小圆环下按置信度与直角几何筛出 3 个真定位环并记录 TL/TR/BL', () => {
        const cx = 200, cy = 200, R = 140, rLoc = R * 0.68 / Math.SQRT2;
        const real = [
            { cx: cx - rLoc, cy: cy - rLoc, score: 0.95, ringOutR: 14 },
            { cx: cx + rLoc, cy: cy - rLoc, score: 0.92, ringOutR: 14 },
            { cx: cx - rLoc, cy: cy + rLoc, score: 0.93, ringOutR: 14 }
        ];
        const decoys = [
            { cx: 30, cy: 30, score: 0.55, ringOutR: 7 },
            { cx: 370, cy: 370, score: 0.50, ringOutR: 7 }
        ];
        const trip = selectRightAngleLocatorTriplet([...decoys, ...real.slice().reverse()]);
        expect(trip).not.toBeNull();
        expect(trip!.TL.cx).toBeCloseTo(real[0].cx, 2);
        expect(trip!.TL.cy).toBeCloseTo(real[0].cy, 2);
        expect(trip!.TR.cx).toBeCloseTo(real[1].cx, 2);
        expect(trip!.BL.cy).toBeCloseTo(real[2].cy, 2);
        expect(Math.hypot(trip!.cx - cx, trip!.cy - cy)).toBeLessThan(1);
        expect(Math.abs(trip!.theta)).toBeLessThan(0.01);
    });

    it('常规码强制回字时 3 个定位框内侧 1 模块白边分隔符全部为 false', () => {
        const m = qrMatrix('https://example.com/separator', 'H')!;
        const px = rasterizeQrMatrix(m, 12, 32);
        const info = analyzePixels(px.data, px.width, px.height);
        const { matrix, order: N } = sampleQrMatrixAnchored(info, 0.5);
        for (let i = 0; i <= 7; i++) {
            expect(matrix[7][i]).toBe(false);
            expect(matrix[i][7]).toBe(false);
            expect(matrix[7][N - 8 + i]).toBe(false);
            expect(matrix[i][N - 8]).toBe(false);
            expect(matrix[N - 8][i]).toBe(false);
            expect(matrix[N - 8 + i][7]).toBe(false);
        }
    });

    it('knockoutCircleWithStroke 外环 signedArea > 0、所有孔洞 signedArea < 0', () => {
        const sNodes = buildWeChatSNodes(110, 110, 15, 8, 0, 225, false);
        const hole = knockoutCircleWithStroke(110, 110, 60, sNodes, 6, '#1c2230');
        expect(hole?.kind).toBe('path');
        if (hole?.kind !== 'path') return;
        expect(hole.rings.length).toBeGreaterThanOrEqual(2);
        expect(signedAreaNodes(hole.rings[0])).toBeGreaterThan(0);
        for (const ring of hole.rings.slice(1)) expect(signedAreaNodes(ring)).toBeLessThan(0);
    });

    it('normalizeRingsWinding 按嵌套深度奇偶归一化任意输入环绕向', () => {
        const outer = circleRing(100, 100, 50, true); // 故意反向
        const hole = circleRing(100, 100, 20, false); // 故意正向
        const norm = normalizeRingsWinding([outer, hole]);
        expect(signedAreaNodes(norm[0])).toBeGreaterThan(0);
        expect(signedAreaNodes(norm[1])).toBeLessThan(0);
    });

    it('qrSceneToSvg 仅输出一个顶层 <defs> 且位于根节点首部', () => {
        const grad = { x1: 0, y1: 0, x2: 1, y2: 1, stops: [{ color: '#ff0000', pos: 0 }, { color: '#0000ff', pos: 1 }] };
        const svg = qrSceneToSvg({
            width: 100, height: 100, color: '#000000', bgColor: '#ffffff', bgRadius: 0,
            transparent: false, bgEnabled: true,
            primitives: [
                { kind: 'circle', cx: 50, cy: 50, r: 30, fill: grad },
                { kind: 'rect', x: 10, y: 10, w: 20, h: 20, fill: grad },
                { kind: 'image', href: 'data:image/png;base64,AA', x: 0, y: 0, w: 20, h: 20, round: true }
            ]
        });
        expect((svg.match(/<defs>/g) || []).length).toBe(1);
        expect(svg.indexOf('<defs>')).toBeGreaterThan(svg.indexOf('<svg '));
        expect(svg.indexOf('<defs>')).toBeLessThan(svg.indexOf('<rect width="100"'));
    });

    it('生成参数 dotScale / roundedRadius / finderStyle 解耦生效', () => {
        const a = buildQrScene({ text: 'finder decouple', style: 'dots', dotScale: 0.6, roundedRadius: 0.2, finderStyle: 'blocks', redrawFinders: true })!;
        const b = buildQrScene({ text: 'finder decouple', style: 'dots', dotScale: 0.95, finderStyle: 'dots', redrawFinders: true })!;
        const circleA = a.scene.primitives.find(p => p.kind === 'circle');
        const circleB = b.scene.primitives.find(p => p.kind === 'circle');
        expect(circleA?.kind === 'circle' && circleB?.kind === 'circle' && circleA.r).toBeLessThan(circleB!.r);
        expect(a.scene.primitives.filter(p => p.kind === 'path' && p.fillRule === 'nonzero')).toHaveLength(3);
        expect(b.scene.primitives.some(p => p.kind === 'path' && p.fillRule === 'evenodd')).toBe(true);

        const r1 = buildQrScene({ text: 'radius', style: 'rounded', roundedRadius: 0.05, redrawFinders: false })!;
        const r2 = buildQrScene({ text: 'radius', style: 'rounded', roundedRadius: 0.45, redrawFinders: false })!;
        const e1 = r1.scene.primitives.find(p => p.kind === 'rect');
        const e2 = r2.scene.primitives.find(p => p.kind === 'rect');
        expect(e1?.kind === 'rect' && e2?.kind === 'rect' && e1.radius).toBeLessThan(e2!.radius!);
    });

    it('常规码 Logo 保护区有效半径统一且结果显式回报', () => {
        const m = qrMatrix('https://example.com/radius-cap', 'M')!;
        const px = rasterizeQrMatrix(m, 10, 24);
        const info = analyzePixels(px.data, px.width, px.height);
        const res = vectorizeImage(info, { engine: 'qr', logoRadiusPct: 30, logoMode: 'blank' });
        expect(res.effectiveLogoRadiusPct).toBe(11.5);
        expect(res.detail).toContain('11.5%');
    });
});
