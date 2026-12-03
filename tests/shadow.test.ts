// 先完成 state 初始化，避免 model→utils→state 循环在入口处提前求值 defaultModel
import '../src/state';
import { describe, expect, it } from 'vitest';
import { shapeFilter } from '../src/style';
import type { CanvasElement } from '../src/types';

const element = (extra: Record<string, unknown> = {}): CanvasElement => ({
    type: 'rect',
    stroke: { width: 0, color: '#000000', style: 'solid', align: 'center', gradient: null },
    shadow: { enabled: true, type: 'drop', color: '#000000', x: 10, y: 6, blur: 12, opacity: 0.6 },
    flipX: false,
    flipY: false,
    ...extra
} as CanvasElement);

describe('投影滤镜', () => {
    it('文本只生成投影，不生成描边扩散伪描边', () => {
        const f = shapeFilter(element({ type: 'text', stroke: { width: 6, color: '#ff0000', style: 'solid', align: 'center', gradient: null } }));
        expect(f).toBe('drop-shadow(10px 6px 12px rgba(0, 0, 0, 0.6))');
    });

    it('非 SVG 描边类型保留描边扩散 + 投影', () => {
        const f = shapeFilter(element({ type: 'line', stroke: { width: 2, color: '#112233', style: 'solid', align: 'center', gradient: null } }));
        expect((f.match(/drop-shadow/g) || []).length).toBe(5);
        expect(f.endsWith('drop-shadow(10px 6px 12px rgba(0, 0, 0, 0.6))')).toBe(true);
    });

    it('内容翻转时投影偏移取反以匹配导出方向，编辑态（未翻转变换）保持原向', () => {
        const flipped = element({ type: 'text', flipX: true, flipY: true });
        expect(shapeFilter(flipped)).toBe('drop-shadow(-10px -6px 12px rgba(0, 0, 0, 0.6))');
        expect(shapeFilter(flipped, false)).toBe('drop-shadow(10px 6px 12px rgba(0, 0, 0, 0.6))');
    });

    it('发光类型不偏移；关闭后为空', () => {
        expect(shapeFilter(element({ shadow: { enabled: true, type: 'glow', color: '#ff0000', x: 40, y: 20, blur: 8, opacity: 1 } })))
            .toBe('drop-shadow(0px 0px 8px #ff0000)');
        expect(shapeFilter(element({ shadow: { enabled: false, type: 'drop', color: '#000000', x: 10, y: 6, blur: 12, opacity: 0.6 } }))).toBe('');
    });
});
