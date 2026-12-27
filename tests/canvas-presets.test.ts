import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import '../src/state';
import {
    DEFAULT_CANVAS_WIDTH, DEFAULT_CANVAS_HEIGHT, CANVAS_PRESET_GROUPS,
    lengthToPx, pxToLength, moveStepPxFromInput, moveStepInputLimits,
    formatMoveStepInput, isLengthUnit, canvasPresetOptionLabel,
    formatLengthDisplay, formatLengthEdit, lengthInputToPx, findCanvasPresetBySize, canvasPresetValue
} from '../src/constants';
import { defaultModel } from '../src/model';
import { rulerTickStep } from '../src/grid';
import { adaptiveControlWidth } from '../src/utils';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('默认 A4 画布与国内外尺寸预设', () => {
    it('默认模型和新建页面均为 A4 纵向（210×297mm @ 96dpi）', () => {
        expect(DEFAULT_CANVAS_WIDTH).toBe(793.7);
        expect(DEFAULT_CANVAS_HEIGHT).toBe(1122.52);
        expect(formatLengthDisplay(DEFAULT_CANVAS_WIDTH, 'mm')).toBe('210');
        expect(formatLengthDisplay(DEFAULT_CANVAS_HEIGHT, 'mm')).toBe('297');
        const model = defaultModel();
        expect(model.canvas.w).toBe(DEFAULT_CANVAS_WIDTH);
        expect(model.canvas.h).toBe(DEFAULT_CANVAS_HEIGHT);
        expect(model.pages?.[0].canvas.w).toBe(DEFAULT_CANVAS_WIDTH);
        expect(model.pages?.[0].canvas.h).toBe(DEFAULT_CANVAS_HEIGHT);
        expect(html).toContain('id="canvasW" value="793.7"');
        expect(html).toContain('id="canvasH" value="1122.52"');
    });

    it('预设覆盖国际纸张、国内开本与物料、北美纸张、300dpi 印刷、社媒和屏幕尺寸', () => {
        expect(CANVAS_PRESET_GROUPS.length).toBeGreaterThanOrEqual(6);
        const all = CANVAS_PRESET_GROUPS.flatMap(g => g.items);
        expect(all.length).toBeGreaterThanOrEqual(35);
        expect(all.some(p => p.label.includes('A4') && p.w === DEFAULT_CANVAS_WIDTH && p.h === DEFAULT_CANVAS_HEIGHT)).toBe(true);
        expect(all.some(p => p.label.includes('大度 16 开'))).toBe(true);
        expect(all.some(p => p.label.includes('名片'))).toBe(true);
        expect(all.some(p => p.label.includes('US Letter'))).toBe(true);
        expect(all.some(p => p.w === 2480 && p.h === 3508)).toBe(true);
        expect(all.some(p => p.label.includes('小红书'))).toBe(true);
        for (const item of all) {
            expect(item.w).toBeGreaterThan(0);
            expect(item.h).toBeGreaterThan(0);
            expect(Number(item.w.toFixed(2))).toBe(item.w);
            const label = canvasPresetOptionLabel(item);
            expect(label).toContain(item.spec || `${item.w}×${item.h}`);
        }
    });
});

describe('步长单位换算', () => {
    it('毫米、厘米、英寸按 CSS 96dpi 换算为像素', () => {
        expect(lengthToPx(25.4, 'mm')).toBeCloseTo(96, 6);
        expect(lengthToPx(1, 'cm')).toBeCloseTo(37.795276, 5);
        expect(lengthToPx(1, 'in')).toBe(96);
        expect(pxToLength(96, 'mm')).toBeCloseTo(25.4, 6);
    });

    it('步长输入始终转换为内部像素位移，并处理空值和上下限', () => {
        expect(moveStepPxFromInput('10', 'mm')).toBeCloseTo(37.7953, 3);
        expect(moveStepPxFromInput('1', 'cm')).toBeCloseTo(37.7953, 3);
        expect(moveStepPxFromInput('', 'px')).toBeGreaterThan(0);
        expect(moveStepPxFromInput('-5', 'px')).toBeGreaterThan(0);
        expect(moveStepPxFromInput('999999', 'cm')).toBe(10000);
        expect(formatMoveStepInput(37.79527559, 'mm')).toBe('10');
        expect(formatMoveStepInput(37.79527559, 'cm')).toBe('1');
    });

    it('不同单位具有合理的输入步进，单位类型校验可靠', () => {
        expect(moveStepInputLimits('px').step).toBe('1');
        expect(moveStepInputLimits('mm').step).toBe('0.1');
        expect(isLengthUnit('mm')).toBe(true);
        expect(isLengthUnit('pt')).toBe(false);
        expect(html).toContain('id="moveStepUnit"');
        expect(html).toContain('<option value="mm">毫米 mm</option>');
    });

    it('标注长度格式化、负值间距回写与单位后缀都使用统一换算', () => {
        expect(formatLengthDisplay(100, 'px')).toBe('100');
        expect(formatLengthDisplay(100, 'mm')).toBe('26.46');
        expect(formatLengthDisplay(lengthToPx(210, 'mm'), 'mm')).toBe('210');
        expect(formatLengthEdit(lengthToPx(10, 'mm'), 'mm')).toBe('10');
        expect(lengthInputToPx('10', 0, 'mm')).toBeCloseTo(37.795276, 5);
        expect(lengthInputToPx('-5', 0, 'mm')).toBeCloseTo(-18.897638, 5);
        expect(lengthInputToPx('abc', 88, 'cm')).toBe(88);
        expect(html).toContain('id="canvasSizeUnit">px</span>');
    });

    it('标尺在非 px 单位下采用当前单位的漂亮刻度，并保持在可读屏幕间距', () => {
        for (const unit of ['px', 'mm', 'cm', 'in'] as const) {
            for (const zoom of [0.25, 0.5, 1, 2]) {
                const stepPx = rulerTickStep(zoom, unit);
                const inUnit = pxToLength(stepPx, unit);
                const mantissa = inUnit / Math.pow(10, Math.floor(Math.log10(inUnit)));
                expect([1, 2, 5, 10].some(m => Math.abs(mantissa - m) < 1e-6)).toBe(true);
                const screenGap = stepPx * zoom;
                expect(screenGap).toBeGreaterThanOrEqual(48);
                expect(screenGap).toBeLessThanOrEqual(122);
            }
        }
    });

    it('标注、画布宽高与辅助线编辑代码已接入当前单位换算', () => {
        const measure = readFileSync(new URL('../src/measure.ts', import.meta.url), 'utf8');
        const actions = readFileSync(new URL('../src/actions.ts', import.meta.url), 'utf8');
        const elements = readFileSync(new URL('../src/elements.ts', import.meta.url), 'utf8');
        const guides = readFileSync(new URL('../src/guides.ts', import.meta.url), 'utf8');
        expect(measure).toContain("unit: LengthUnit | null = state.moveStepUnit");
        expect(measure).toContain('appendMeasureUnit(parent, unit)');
        expect(measure).toContain('lengthInputToPx(input.value, NaN, unit || \'px\')');
        expect(actions).toContain('syncCanvasSize();\n            drawRulers();\n            drawGuides();\n            drawMeasure();');
        expect(elements).toContain('lengthInputToPx($<HTMLInputElement>(\'canvasW\').value, c.w, unit)');
        expect(guides).toContain("posInp.step = unit === 'px' ? '1' : unit === 'in' ? '0.05' : '0.1';");
    });

    it('A4 物理预设反算毫米无取整尾差，预设选择与自定义尺寸匹配正确', () => {
        const a4 = CANVAS_PRESET_GROUPS[0].items[0];
        expect(formatLengthDisplay(a4.w, 'mm')).toBe('210');
        expect(formatLengthDisplay(a4.h, 'mm')).toBe('297');
        expect(findCanvasPresetBySize(a4.w, a4.h)?.label).toContain('A4');
        expect(canvasPresetValue(a4)).toBe('793.7x1122.52');
        const actions = readFileSync(new URL('../src/actions.ts', import.meta.url), 'utf8');
        const presetBlock = actions.slice(actions.indexOf('canvasPreset: () => {'), actions.indexOf('moveStep: () => {'));
        expect(presetBlock).toContain('select.value = chosenValue');
        expect(presetBlock).not.toContain("select.value = ''");
        expect(presetBlock).toContain('\\d+(?:\\.\\d+)?');
    });

    it('三个尺寸/步长控件按文字实测宽度计算，并受最小最大宽度约束', () => {
        expect(adaptiveControlWidth(40, 58, 140, 28)).toBe(68);
        expect(adaptiveControlWidth(2, 58, 140, 28)).toBe(58);
        expect(adaptiveControlWidth(900, 116, 380, 44)).toBe(380);
        const utils = readFileSync(new URL('../src/utils.ts', import.meta.url), 'utf8');
        expect(utils).toContain("fitAdaptiveControlWidth($opt('canvasW')");
        expect(utils).toContain("fitAdaptiveControlWidth($opt('canvasH')");
        expect(utils).toContain("fitAdaptiveControlWidth($opt('canvasPreset')");
        expect(utils).toContain("fitAdaptiveControlWidth($opt('moveStep')");
    });
});
