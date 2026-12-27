import { describe, expect, it } from 'vitest';
import { circleRing, finderPrimitives, primitiveToSvg, qrSceneToSvg, roundedRectRing } from '../src/qr-core';
import { analyzePixels, createSampleWxacodePixels, vectorizeImage } from '../src/qr-vectorize';
import { captureVisualStyle, scaleVisualStyle, visualStrokeScale } from '../src/style';
import type { CanvasElement } from '../src/types';

describe('定位环零描边纯填充带孔洞曲线', () => {
    it('常规二维码 rounded / dots 的 7×7 回字外框输出为带圆角孔洞的纯填充闭合路径', () => {
        for (const style of ['rounded', 'dots'] as const) {
            const prims = finderPrimitives(0, 0, 25, 12, style, '#123456');
            const outer = prims[0];
            expect(outer.kind).toBe('path');
            if (outer.kind !== 'path') continue;
            expect(outer.rings).toHaveLength(2);
            expect(outer.fillRule).toBe('evenodd');
            expect(outer.stroke).toBeUndefined();
            expect(outer.strokeWidth).toBeUndefined();
            expect(outer.rings[0]).toHaveLength(8);
            expect(outer.rings[1]).toHaveLength(8);
            const svg = primitiveToSvg(outer, '#123456');
            expect(svg).toContain('fill-rule="evenodd"');
            expect(svg).not.toContain('stroke=');
            // 外环 7×7、内孔 5×5 的四角控制点均在对应边界内
            expect(Math.min(...outer.rings[0].map(n => n.x))).toBe(0);
            expect(Math.max(...outer.rings[0].map(n => n.x))).toBe(84);
            expect(Math.min(...outer.rings[1].map(n => n.x))).toBe(12);
            expect(Math.max(...outer.rings[1].map(n => n.x))).toBe(72);
        }
    });

    it('太阳码 3 个同心圆定位外环输出为 4 节点贝塞尔带内孔闭合路径（零描边）', () => {
        const px = createSampleWxacodePixels('classic');
        const info = analyzePixels(px.data, px.width, px.height);
        const res = vectorizeImage(info, { engine: 'auto', logoMode: 'none' });
        expect(res.engineUsed).toBe('parametric');
        const rings = res.scene.primitives.filter(p =>
            p.kind === 'path' && p.fillRule === 'evenodd' && p.rings.length === 2 && p.rings.every(r => r.length === 4));
        expect(rings).toHaveLength(3);
        expect(rings.every(p => p.kind === 'path' && !p.stroke && p.strokeWidth === undefined)).toBe(true);
        expect(qrSceneToSvg(res.scene)).toContain('fill-rule="evenodd"');
    });

    it('贝塞尔圆环与圆角矩形环的逆绕向内孔半径正确且内孔保持正圆', () => {
        const outer = circleRing(50, 50, 20);
        const inner = circleRing(50, 50, 14, true);
        expect(outer).toHaveLength(4);
        expect(inner).toHaveLength(4);
        expect(Math.min(...outer.map(n => n.x))).toBe(30);
        expect(Math.max(...outer.map(n => n.x))).toBe(70);
        expect(Math.min(...inner.map(n => n.x))).toBe(36);
        expect(Math.max(...inner.map(n => n.x))).toBe(64);
        // 逐段采样三次贝塞尔中点：内孔四段弧必须全部落在半径 14 的正圆上（防止逆绕向控制柄 Y 错位）
        for (let i = 0; i < inner.length; i++) {
            const a = inner[i], b = inner[(i + 1) % inner.length];
            const p0 = [a.x, a.y], p1 = [a.ox ?? a.x, a.oy ?? a.y];
            const p2 = [b.ix ?? b.x, b.iy ?? b.y], p3 = [b.x, b.y];
            const mx = (p0[0] + 3 * p1[0] + 3 * p2[0] + p3[0]) / 8;
            const my = (p0[1] + 3 * p1[1] + 3 * p2[1] + p3[1]) / 8;
            expect(Math.abs(Math.hypot(mx - 50, my - 50) - 14)).toBeLessThan(0.01);
        }
        const rr = roundedRectRing(0, 0, 84, 84, 11.4, true);
        expect(rr).toHaveLength(8);
        expect(Math.max(...rr.map(n => n.x))).toBe(84);
    });
});

describe('组合等比缩放视觉样式无损往返', () => {
    const makeMember = (): CanvasElement => ({
        id: 'el_scale', type: 'rect', name: 'finder ring', x: 10, y: 10, w: 100, h: 100,
        rotation: 0, skewX: 0, skewY: 0, pivotX: 0.5, pivotY: 0.5,
        opacity: 1, visible: true, locked: false, exportVisible: true, blendMode: 'normal',
        zIndex: 1, groupId: 'grp_scale_test', linkId: null, clipId: null, maskAssetId: null,
        borderRadius: 12, shapeParams: {},
        fill: { mode: 'solid', color: '#111111', enabled: true, alpha: 1 },
        stroke: { color: '#111111', width: 8, style: 'solid', align: 'center', gradient: null },
        line: { style: 'solid', width: 5, color: '#111111', startCap: 'none', endCap: 'none', wavyAmp: 6 },
        shadow: { enabled: false, type: 'drop', color: '#000000', x: 0, y: 0, blur: 0, opacity: 0 }
    } as unknown as CanvasElement);

    it('0.5× 缩小后再 2× 放大，描边/线宽/波浪振幅/圆角恢复原值', () => {
        const el = makeMember();
        const base = captureVisualStyle(el);
        const k1 = visualStrokeScale(0.5, 0.5);
        scaleVisualStyle(el, base, k1);
        expect(el.stroke!.width).toBe(4);
        expect(el.line!.width).toBe(2.5);
        expect(el.line!.wavyAmp).toBe(3);
        expect(el.borderRadius).toBe(6);

        const k2 = visualStrokeScale(2, 2);
        scaleVisualStyle(el, base, k1 * k2);
        expect(el.stroke!.width).toBe(base.strokeWidth);
        expect(el.line!.width).toBe(base.lineWidth);
        expect(el.line!.wavyAmp).toBe(base.wavyAmp);
        expect(el.borderRadius).toBe(base.borderRadius);
    });

    it('逐帧从起点快照换算，不累乘，缩到极小再放大不丢失精度', () => {
        const el = makeMember();
        const base = captureVisualStyle(el);
        for (let i = 1; i <= 20; i++) {
            const k = 1 - i * 0.025; // 0.975 → 0.5
            scaleVisualStyle(el, base, visualStrokeScale(k, k));
        }
        expect(el.stroke!.width).toBe(4);
        for (let i = 1; i <= 20; i++) {
            const k = 0.5 + i * 0.025; // 0.525 → 1.0
            scaleVisualStyle(el, base, visualStrokeScale(k, k));
        }
        expect(el.stroke!.width).toBe(base.strokeWidth);
        expect(el.line!.width).toBe(base.lineWidth);
        expect(el.borderRadius).toBe(base.borderRadius);
    });
});
