// 先完成 state 初始化，避免 model→state 循环在入口处提前求值 defaultModel
import '../src/state';
import { describe, expect, it } from 'vitest';
import {
    hasAsymmetricRadii, parseBoxShadow, parseLinearGradient, parseRepeatingLinearGradient,
    roundedRectCurveNodes
} from '../src/template-convert';

describe('渐变色标解析', () => {
    it('支持 Chrome 计算出的双位置色标（rgb(...) 0px 3px）', () => {
        const g = parseLinearGradient(
            'linear-gradient(90deg, rgb(0, 0, 0) 0px 3px, rgb(255, 255, 255) 3px 10px)',
            { x: 0, y: 0, w: 100, h: 100 }
        );
        expect(g).toBeTruthy();
        expect(g!.angle).toBe(90);
        // 双位置色标展开为同色两个位置 → 硬边过渡
        expect(g!.stops.map(s => s.pos)).toEqual([0, 3, 3, 10]);
        expect(g!.stops.map(s => s.color)).toEqual(['#000000', '#000000', '#ffffff', '#ffffff']);
    });

    it('支持无单位的 0 位置', () => {
        const g = parseLinearGradient(
            'linear-gradient(90deg, rgb(0, 0, 0) 0, rgb(255, 255, 255) 100%)',
            { x: 0, y: 0, w: 100, h: 100 }
        );
        expect(g).toBeTruthy();
        expect(g!.stops[0].pos).toBe(0);
        expect(g!.stops[1].pos).toBe(100);
    });

    it('保留普通百分比色标', () => {
        const g = parseLinearGradient(
            'linear-gradient(180deg, rgb(255, 255, 255) 0%, rgb(0, 0, 0) 100%)',
            { x: 0, y: 0, w: 100, h: 200 }
        );
        expect(g).toBeTruthy();
        expect(g!.angle).toBe(180);
        expect(g!.stops.length).toBe(2);
        expect(g!.stops[0].pos).toBe(0);
        expect(g!.stops[1].pos).toBe(100);
    });

    it('repeating 渐变的周期按双位置色标计算', () => {
        const g = parseRepeatingLinearGradient(
            'repeating-linear-gradient(90deg, rgb(0, 0, 0) 0px 10px, rgb(255, 255, 255) 10px 20px)',
            { x: 0, y: 0, w: 100, h: 100 }
        );
        expect(g).toBeTruthy();
        expect(g!.angle).toBe(90);
        expect(g!.period).toBeCloseTo(20, 3);
        expect(g!.start).toBeCloseTo(0, 3);
        expect(g!.stops.map(s => s.pos)).toEqual([0, 10, 10, 20]);
    });

    it('repeating 渐变的 px 位置按渐变线长度换算', () => {
        const g = parseRepeatingLinearGradient(
            'repeating-linear-gradient(180deg, rgb(0, 0, 0) 0px 50px, rgb(255, 255, 255) 50px 100px)',
            { x: 0, y: 0, w: 200, h: 200 }
        );
        expect(g).toBeTruthy();
        expect(g!.period).toBeCloseTo(50, 3);
    });
});

describe('box-shadow 解析', () => {
    it('blur=0 且 spread>0 → 实心外框阴影（转居外描边）', () => {
        const s = parseBoxShadow('rgba(0, 0, 0, 0.25) 0px 0px 0px 6px');
        expect(s).toBeTruthy();
        expect(s!.kind).toBe('outer');
        expect(s!.spread).toBe(6);
        expect(s!.blur).toBe(0);
        expect(s!.color).toBe('#000000');
        expect(s!.alpha).toBeCloseTo(0.25, 2);
    });

    it('带模糊的阴影仍是普通投影', () => {
        const s = parseBoxShadow('rgba(20, 30, 40, 0.4) 4px 8px 12px');
        expect(s).toBeTruthy();
        expect(s!.kind).toBe('drop');
        expect(s!.x).toBe(4);
        expect(s!.y).toBe(8);
        expect(s!.blur).toBe(12);
        expect(s!.spread).toBe(0);
        expect(s!.color).toBe('#141e28');
    });

    it('none 与空值返回 null', () => {
        expect(parseBoxShadow('none')).toBeNull();
        expect(parseBoxShadow('')).toBeNull();
    });
});

describe('非对称圆角 → 原生闭合曲线', () => {
    it('识别四角不一致的圆角', () => {
        expect(hasAsymmetricRadii([370, 370, 0, 0])).toBe(true);
        expect(hasAsymmetricRadii([24, 24, 24, 24])).toBe(false);
        expect(hasAsymmetricRadii([0, 0, 0, 0])).toBe(false);
    });

    it('保留上圆下平的圆角比例', () => {
        const nodes = roundedRectCurveNodes([370, 370, 0, 0], 740, 1200);
        expect(nodes.length).toBe(4);
        // radius 为短边比例：370 / 740 = 0.5
        expect(nodes[0].radius).toBeCloseTo(0.5, 3);
        expect(nodes[1].radius).toBeCloseTo(0.5, 3);
        expect(nodes[2].radius).toBe(0);
        expect(nodes[3].radius).toBe(0);
        // 四角顺序：左上 / 右上 / 右下 / 左下
        expect(nodes.map(n => [n.x, n.y])).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]]);
        // 直线段：控制柄与锚点重合
        nodes.forEach(n => {
            expect(n.ix).toBe(n.x);
            expect(n.iy).toBe(n.y);
            expect(n.ox).toBe(n.x);
            expect(n.oy).toBe(n.y);
            expect(n.cornerMode).toBe('fillet');
        });
    });

    it('圆角比例按短边计算', () => {
        const nodes = roundedRectCurveNodes([100, 100, 100, 100], 400, 200);
        expect(nodes[0].radius).toBeCloseTo(0.5, 3);
    });
});
