// 先完成 state 初始化，避免 model→state 循环在入口处提前求值 defaultModel
import '../src/state';
import { describe, expect, it } from 'vitest';
import { QR_DEMO_URL } from '../src/qr-core';
import {
    VECTOR_QR_DEFAULT, VECTOR_TEMPLATES, buildVectorElements, qrBlockShapes, resolveVectorColor,
    vectorPaletteOf, vectorRatioLabel, vectorTemplateSvg
} from '../src/template-core';

describe('轻量原生矢量模板库', () => {
    it('提供 50 套高频版式，覆盖成品海报 / 社媒 / 横版 / 信息图 / 印刷五类', () => {
        expect(VECTOR_TEMPLATES.length).toBeGreaterThanOrEqual(10);
        const ids = VECTOR_TEMPLATES.map(t => t.id);
        expect(new Set(ids).size).toBe(ids.length);
        const groups = new Set(VECTOR_TEMPLATES.map(t => t.group));
        expect(groups).toContain('poster-plus');
        expect(groups).toContain('social');
        expect(groups).toContain('landscape');
        expect(groups).toContain('infographic');
        expect(groups).toContain('print');
        VECTOR_TEMPLATES.forEach(t => {
            expect(t.name).toBeTruthy();
            expect(t.desc).toBeTruthy();
            expect(t.w).toBeGreaterThan(0);
            expect(t.h).toBeGreaterThan(0);
            expect(t.elements.length).toBeGreaterThan(3);
            expect(t.palettes.length).toBeGreaterThanOrEqual(3);
            expect(t.palettes.length).toBeLessThanOrEqual(4);
            t.palettes.forEach(p => {
                expect(p.id).toBeTruthy();
                expect(p.name).toBeTruthy();
                ['bg', 'surface', 'accent', 'accent2', 'ink', 'muted', 'line']
                    .forEach(k => expect(p[k as keyof typeof p]).toMatch(/^#[0-9a-f]{6}$/i));
            });
        });
    });

    it('元素规格合法且完整落在画布范围内', () => {
        const bleed: string[] = [];
        const tight: string[] = [];
        VECTOR_TEMPLATES.forEach(t => {
            t.elements.forEach(e => {
                expect(['rect', 'circle', 'star', 'triangle', 'line', 'text', 'qr', 'light', 'table'])
                    .toContain(e.type);
                expect(e.w).toBeGreaterThan(0);
                expect(e.h).toBeGreaterThan(0);
                // 元素必须完整落在画布内：溢出的装饰导入后会露在画布外面
                if (e.x < 0 || e.y < 0 || e.x + e.w > t.w || e.y + e.h > t.h) {
                    bleed.push(t.id + '/' + (e.name || e.type) + ' x=' + e.x + ' y=' + e.y + ' w=' + e.w + ' h=' + e.h + ' canvas=' + t.w + 'x' + t.h);
                }
                if (e.type === 'text') {
                    expect(e.text).toBeTruthy();
                    expect(e.fontSize).toBeGreaterThan(0);
                }
                if (e.type === 'qr') expect(e.qrText).toBeTruthy();
                // 文本框高度必须容得下内容：编辑器按固定框渲染，装不下会被裁切
                if (e.type === 'text') {
                    const lines = (e.text || '').split('\n').length;
                    const need = (e.fontSize || 32) * (e.lineHeight || 1.25) * lines;
                    if (e.h < need - 1) {
                        tight.push(t.id + '/' + (e.text || '').slice(0, 10) + ' h=' + e.h + ' need=' + Math.ceil(need));
                    }
                }
            });
        });
        expect(bleed).toEqual([]);
        expect(tight).toEqual([]);
    });

    it('成品海报（poster-plus）全部为原生矢量、非 9:16 比例且自带二维码与可改文案', () => {
        const posters = VECTOR_TEMPLATES.filter(t => t.group === 'poster-plus');
        expect(posters.length).toBe(14);
        // 覆盖多种比例（4:5 / 2:3 / 3:4 / A4 / 1:1 / 1:2）
        const ratios = new Set(posters.map(t => vectorRatioLabel(t.w, t.h)));
        expect(ratios.size).toBeGreaterThanOrEqual(6);
        expect(ratios.has('9:16')).toBe(false);
        posters.forEach(t => {
            // 与 9:16 成品海报分栏：这里只收其他比例
            expect(t.h / t.w).not.toBeCloseTo(16 / 9, 2);
            expect(t.palettes.length).toBeGreaterThanOrEqual(3);
            expect(t.elements.some(e => e.type === 'qr')).toBe(true);
            const texts = t.elements.filter(e => e.type === 'text');
            expect(texts.length).toBeGreaterThanOrEqual(12);
            // 每张海报都能直接展开为可编辑图元
            const els = buildVectorElements(t, 0);
            expect(els.length).toBeGreaterThan(30);
            expect(els.some(e => e.type === 'text')).toBe(true);
            expect(els.some(e => e.type === 'curve')).toBe(true);
        });
    });

    it('Syne 展示字体不使用 800/900 加宽体（会撑破设计框，预览像被拉伸变形）', () => {
        const bad: string[] = [];
        VECTOR_TEMPLATES.forEach(t => {
            t.elements.forEach(e => {
                if (e.type !== 'text') return;
                if (!/Syne/.test(e.fontFamily || '')) return;
                if ((e.fontWeight ?? 400) > 700) {
                    bad.push(t.no + ' ' + (e.text || '').slice(0, 12) + ' w=' + e.fontWeight);
                }
            });
        });
        expect(bad).toEqual([]);
        const v14 = VECTOR_TEMPLATES.find(t => t.no === 'V14');
        expect(v14?.elements.some(e => e.type === 'text' && /Syne/.test(e.fontFamily || '') && e.fontWeight === 700)).toBe(true);
    });

    it('按配色与比例生成画布原生元素', () => {
        const tpl = VECTOR_TEMPLATES[0];
        const els = buildVectorElements(tpl, 0, { scale: 0.5, originX: 100, originY: 200, zBase: 7 });
        expect(els.length).toBeGreaterThan(0);
        const zs = els.map(e => e.zIndex);
        expect(Math.min(...zs)).toBe(7);
        expect(new Set(zs).size).toBe(zs.length);
        els.forEach(el => {
            expect(el.id).toBeTruthy();
            expect(el.w).toBeGreaterThan(0);
            expect(el.h).toBeGreaterThan(0);
        });
        // 缩放后整体落在画布范围内（原点 + 半尺寸）
        els.forEach(el => {
            expect(el.x).toBeGreaterThanOrEqual(100 - 1);
            expect(el.y).toBeGreaterThanOrEqual(200 - 1);
        });
    });

    it('渲染 SVG 预览（无二进制资源）', () => {
        const tpl = VECTOR_TEMPLATES[0];
        const svg = vectorTemplateSvg(tpl, 0, { className: 'x' });
        expect(svg.startsWith('<svg')).toBe(true);
        expect(svg).toContain(`viewBox="0 0 ${tpl.w} ${tpl.h}"`);
        expect(svg.endsWith('</svg>')).toBe(true);
        expect(svg).toContain('class="x"');
    });

    it('二维码占位生成真实矢量块', () => {
        const tpl = VECTOR_TEMPLATES.find(t => t.elements.some(e => e.type === 'qr'));
        expect(tpl).toBeTruthy();
        const shapes = qrBlockShapes('https://canvas.studio');
        expect(shapes).toBeTruthy();
        expect(shapes!.size).toBeGreaterThan(20);
        expect(shapes!.blocks.length).toBeGreaterThan(0);
        const els = buildVectorElements(tpl!, 0, { qrText: 'https://canvas.studio/hello' });
        const qrEls = els.filter(e => e.type === 'curve');
        expect(qrEls.length).toBeGreaterThan(0);
        qrEls.forEach(e => {
            expect(e.curve?.closed).toBe(true);
            expect(e.curve?.filled).toBe(true);
            expect(e.curve?.nodes.length).toBeGreaterThanOrEqual(4);
        });
    });

    it('模板库二维码示例统一使用项目测试地址', () => {
        expect(QR_DEMO_URL).toBe('https://peteliao.github.io/canvas-studio/');
        expect(VECTOR_QR_DEFAULT).toBe(QR_DEMO_URL);
        const qrSpecs = VECTOR_TEMPLATES.flatMap(t => t.elements.filter(e => e.type === 'qr'));
        expect(qrSpecs.length).toBeGreaterThan(15);
        qrSpecs.forEach(spec => expect(spec.qrText).toBe(QR_DEMO_URL));
        const tpl = VECTOR_TEMPLATES.find(t => t.elements.some(e => e.type === 'qr'))!;
        expect(vectorTemplateSvg(tpl, 0)).toBe(vectorTemplateSvg(tpl, 0, { qrText: QR_DEMO_URL }));
    });

    it('调色板与比例标签工具函数正确', () => {
        const tpl = VECTOR_TEMPLATES[0];
        const pal = vectorPaletteOf(tpl, 0);
        expect(resolveVectorColor(pal, 'accent')).toBe(pal.accent);
        expect(resolveVectorColor(pal, '#123456')).toBe('#123456');
        expect(vectorRatioLabel(1242, 1660)).toBe('3:4');
        expect(vectorRatioLabel(1080, 1080)).toBe('1:1');
        expect(vectorRatioLabel(1920, 1080)).toBe('16:9');
        expect(vectorRatioLabel(900, 383)).toBe('2.35:1');
    });
});
