import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { CanvasElement } from '../src/types';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

/* -------------------- 轻量假 DOM -------------------- */
class FakeEl {
    id: string;
    tagName: string;
    hidden = false;
    textContent = '';
    value = '';
    placeholder = '';
    title = '';
    className = '';
    disabled = false;
    private attrs: Record<string, string> = {};
    offsetWidth = 222;
    offsetHeight = 260;
    dataset: Record<string, string> = {};
    children: FakeEl[] = [];
    private classes = new Set<string>();
    private listeners: Record<string, Array<(e: any) => void>> = {};
    style: Record<string, any> = {
        setProperty(k: string, v: string) { this[k] = v; },
        removeProperty(k: string) { delete this[k]; }
    };

    constructor(id = '', tag = 'div') {
        this.id = id;
        this.tagName = tag.toUpperCase();
        this.classList = {
            add: (...cs: string[]) => cs.forEach(c => this.classes.add(c)),
            remove: (...cs: string[]) => cs.forEach(c => this.classes.delete(c)),
            contains: (c: string) => this.classes.has(c),
            toggle: (c: string, force?: boolean) => {
                const next = force === undefined ? !this.classes.has(c) : force;
                if (next) this.classes.add(c); else this.classes.delete(c);
                return next;
            }
        };
    }
    classList: { add(...c: string[]): void; remove(...c: string[]): void; contains(c: string): boolean; toggle(c: string, f?: boolean): boolean };

    get childElementCount(): number { return this.children.length; }
    setAttribute(k: string, v: string): void { this.attrs[k] = String(v); }
    getAttribute(k: string): string | null { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k: string): void { delete this.attrs[k]; }
    appendChild(c: FakeEl): FakeEl { this.children.push(c); return c; }
    addEventListener(type: string, fn: (e: any) => void): void { (this.listeners[type] ||= []).push(fn); }
    emit(type: string, extra: Record<string, unknown> = {}): void {
        (this.listeners[type] || []).forEach(fn => fn(Object.assign({ target: this, key: '', preventDefault() {}, stopPropagation() {} }, extra)));
    }
    querySelectorAll(sel: string): FakeEl[] {
        return sel === '[data-paint-color]' ? this.children.filter(c => !!c.dataset.paintColor) : [];
    }
    querySelector(): FakeEl | null { return null; }
    contains(): boolean { return false; }
    closest(): FakeEl | null { return null; }
    getBoundingClientRect(): { left: number; top: number; right: number; bottom: number } {
        return { left: 20, top: 120, right: 76, bottom: 170 };
    }
    blur(): void { if (fakeDocument.activeElement === this) fakeDocument.activeElement = null; }
    getContext(): { getImageData: () => { data: Uint8ClampedArray } } {
        return { getImageData: () => ({ data: new Uint8ClampedArray([255, 0, 0, 255]) }) };
    }
}

const fakeElements = new Map<string, FakeEl>();
const fakeDocument = {
    activeElement: null as FakeEl | null,
    getElementById: (id: string): FakeEl | null => fakeElements.get(id) || null,
    createElement: (tag: string): FakeEl => new FakeEl('', tag),
    createElementNS: (_ns: string, tag: string): FakeEl => new FakeEl('', tag),
    addEventListener: () => {},
    querySelectorAll: (): FakeEl[] => [],
    querySelector: (): FakeEl | null => null
};

(globalThis as unknown as { document: unknown }).document = fakeDocument;
(globalThis as unknown as { window: unknown }).window = globalThis;
(globalThis as unknown as { addEventListener: unknown }).addEventListener = () => {};
(globalThis as unknown as { getComputedStyle: unknown }).getComputedStyle = () => ({ backgroundColor: '#e9ecf4' });

/* -------------------- 模块边界 mock（保留真实业务逻辑） -------------------- */
const { commitMock, scheduleCommitMock, syncElementMock, drawMeasureMock, useColorMock, setToolMock, renderModelMock } = vi.hoisted(() => ({
    commitMock: vi.fn(),
    scheduleCommitMock: vi.fn(),
    syncElementMock: vi.fn(),
    drawMeasureMock: vi.fn(),
    useColorMock: vi.fn(),
    setToolMock: vi.fn(),
    renderModelMock: vi.fn()
}));

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));
vi.mock('../src/history', () => ({
    commit: commitMock, scheduleCommit: scheduleCommitMock, hasPendingCommit: () => false,
    snapshotJSON: () => '{}', initHistory: vi.fn()
}));
vi.mock('../src/render', () => ({ syncElement: syncElementMock, renderAll: vi.fn() }));
vi.mock('../src/measure', () => ({ drawMeasure: drawMeasureMock }));
vi.mock('../src/panel', () => ({ updateUI: vi.fn() }));
vi.mock('../src/alignguide', () => ({
    hideAlignPreview: vi.fn(), scheduleAlignHighlight: vi.fn(), showAlignPreview: vi.fn(), syncBoundaryToggle: vi.fn()
}));
vi.mock('../src/view', () => ({ canvasCenterFor: () => ({ x: 0, y: 0 }) }));
vi.mock('../src/lightrig', () => ({ drawLightRig: vi.fn() }));
vi.mock('../src/selection', () => ({ setSelection: vi.fn() }));
vi.mock('../src/swatches', () => ({ useColor: useColorMock }));
vi.mock('../src/copy-color', () => ({ copyHexColor: vi.fn(async () => true) }));
vi.mock('../src/tools', () => ({ setTool: setToolMock }));
vi.mock('../src/interaction', () => ({
    clientToWorld: (x: number, y: number) => {
        // 与 interaction.ts 中 clientToWorld 在 viewport.left/top = 0 时一致
        return { x: (x - state.pan.x) / state.zoom, y: (y - state.pan.y) / state.zoom };
    },
    worldToLocalPoint: (el: CanvasElement, p: { x: number; y: number }) => {
        // 测试元素 rotation/skew = 0、pivot 默认 0.5，此处用通用几何模块精确转换
        return elementWorldToLocal(el, p);
    }
}));
vi.mock('../src/exporter', () => ({ renderModelToCanvas: renderModelMock }));

import { state } from '../src/state';
import { buildElement } from '../src/model';
import { elementWorldToLocal } from '../src/geometry';
import {
    applyBucketColor, applyPaintColorNow, applyPaintNone, bindPaintPopoverControls,
    bucketColor, bucketDetectTarget, closePaintPopover, commitBucketPicker,
    elementSlotColor, openBucketPicker, setBucketColor, syncBucketFromSelection
} from '../src/bucket';
import { applyPaintStrokeWidth, syncPaintStrokeWidth } from '../src/railstroke';
import { pickEyedropperAt, warmEyedropper, releaseEyedropper } from '../src/eyedropper';
import { applyLightColor } from '../src/lighting';

function makeRect(id: string, x = 0, y = 0, w = 100, h = 100): CanvasElement {
    const el = buildElement('rect', x, y);
    el.id = id;
    el.w = w; el.h = h;
    el.rotation = 0; el.skewX = 0; el.skewY = 0; el.pivotX = 0.5; el.pivotY = 0.5;
    el.fill.mode = 'solid'; el.fill.color = '#112233';
    el.stroke.width = 2; el.stroke.color = '#334455'; el.stroke.align = 'center';
    return el;
}

function seedPopoverDom(): void {
    fakeElements.clear();
    const ids = [
        'paintPopTitle', 'paintPopChip', 'paintPopNone', 'paintPopWidth', 'paintPopWidthHint',
        'bucketFillSlot', 'bucketStrokeSlot', 'bucketFillChip', 'bucketStrokeChip', 'railBucket',
        'paintPopPick', 'paintPopClose', 'toast'
    ];
    ids.forEach(id => fakeElements.set(id, new FakeEl(id)));
    const pop = new FakeEl('paintPopover'); pop.hidden = true; fakeElements.set('paintPopover', pop);
    const hex = new FakeEl('paintPopHex', 'input'); hex.value = '#4F6BFF'; fakeElements.set('paintPopHex', hex);
    const sw = new FakeEl('paintPopSwatches'); fakeElements.set('paintPopSwatches', sw);
    const range = new FakeEl('paintPopWidthRange', 'input'); fakeElements.set('paintPopWidthRange', range);
    const num = new FakeEl('paintPopWidthNum', 'input'); fakeElements.set('paintPopWidthNum', num);
    const vp = new FakeEl('viewport');
    vp.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 } as DOMRect);
    fakeElements.set('viewport', vp);
}

beforeEach(() => {
    vi.clearAllMocks();
    seedPopoverDom();
    state.model.elements = [];
    state.selection = [];
    state.tool = 'select';
    state.zoom = 1;
    state.pan = { x: 0, y: 0 };
    state.bucketSlot = 'fill';
    state.settings.bucketFillColor = '#4f6bff';
    state.settings.bucketStrokeColor = '#1c2230';
    closePaintPopover();
    releaseEyedropper();
    setToolMock.mockImplementation((name: string) => { state.tool = name; });
});

/* ==================== 1. 颜料桶不反写色槽 ==================== */
describe('颜料桶串色修复：色槽与选中同步隔离', () => {
    it('颜料桶模式下 syncBucketFromSelection 不覆写预设的双色槽，非颜料桶下正常同步', () => {
        const el = makeRect('a', 0, 0, 100, 100);
        el.fill.color = '#aa0000';
        el.stroke.color = '#00aa00';
        state.model.elements.push(el);
        state.selection = [el.id];

        // 用户在颜料桶模式下预设了填充红、描边“无”
        setBucketColor('fill', '#ff5500');
        setBucketColor('stroke', 'none');
        state.bucketSlot = 'fill';

        // 模拟颜料桶上色后 setSelection 触发 syncBucketFromSelection
        state.tool = 'bucket';
        syncBucketFromSelection();
        expect(state.settings.bucketFillColor).toBe('#ff5500');
        expect(state.settings.bucketStrokeColor).toBe('none');
        expect(state.bucketSlot).toBe('fill');

        // 非颜料桶工具选中时恢复自动同步
        state.tool = 'select';
        syncBucketFromSelection();
        expect(state.settings.bucketFillColor).toBe('#aa0000');
        expect(state.settings.bucketStrokeColor).toBe('#00aa00');
    });
});

/* ==================== 2. 弹窗连续调色与身份提示 ==================== */
describe('弹窗状态与连续调色修复', () => {
    it('非颜料桶有选中物件时，连续多次 commitBucketPicker / 色板 / 取色器预览都作用于选中物件', () => {
        const el = makeRect('a');
        state.model.elements.push(el);
        state.selection = [el.id];
        state.tool = 'select';

        openBucketPicker('fill', true);
        expect(fakeElements.get('paintPopTitle')!.textContent).toBe('填充设置 · 编辑选中物件');

        // 连续三次调色：第二次、第三次都不应因布尔副本重置而失效
        commitBucketPicker('#101010');
        expect(el.fill.color).toBe('#101010');
        applyPaintColorNow('#202020');
        expect(el.fill.color).toBe('#202020');
        commitBucketPicker('#303030');
        expect(el.fill.color).toBe('#303030');
        expect(bucketColor('fill')).toBe('#303030');

        // 切到描边槽后连续调整描边颜色也保持作用于选中物件
        openBucketPicker('stroke', false);
        expect(fakeElements.get('paintPopTitle')!.textContent).toBe('描边设置 · 编辑选中物件');
        commitBucketPicker('#404040');
        commitBucketPicker('#505050');
        expect(el.stroke.color).toBe('#505050');
        expect(el.stroke.width).toBeGreaterThan(0);
        expect(commitMock.mock.calls.length).toBeGreaterThanOrEqual(5);
    });

    it('颜料桶模式或无选中物件时标题显示「颜料桶涂色」，调色写入色槽而非选中物件', () => {
        const el = makeRect('a');
        state.model.elements.push(el);
        state.selection = [el.id];
        state.tool = 'bucket';

        openBucketPicker('fill', false);
        expect(fakeElements.get('paintPopTitle')!.textContent).toBe('填充设置 · 颜料桶涂色');
        commitBucketPicker('#778899');
        commitBucketPicker('#aabbcc');
        expect(el.fill.color).toBe('#112233');
        expect(bucketColor('fill')).toBe('#aabbcc');

        applyPaintNone();
        expect(bucketColor('fill')).toBe('none');
        expect(el.fill.enabled).toBe(true);
    });

    it('弹窗 Hex 输入框支持实时预览与连续提交（含无 # 前缀与 Enter 提交）', () => {
        const el = makeRect('a');
        state.model.elements.push(el);
        state.selection = [el.id];
        state.tool = 'select';
        bindPaintPopoverControls();
        openBucketPicker('fill', true);

        const hex = fakeElements.get('paintPopHex')!;
        fakeDocument.activeElement = hex;
        hex.value = '33aa66';
        hex.emit('input');
        expect(el.fill.color).toBe('#33aa66');

        // 连续第二次输入新 Hex 并 change 提交
        hex.value = '#c8102e';
        hex.emit('change');
        expect(el.fill.color).toBe('#c8102e');
        expect(hex.classList.contains('invalid')).toBe(false);

        // Enter 提交（不带 # 的 6 位 Hex）
        hex.value = '0088FF';
        hex.emit('keydown', { key: 'Enter' });
        expect(el.fill.color).toBe('#0088ff');

        // 非法输入不写入颜色并标记 invalid
        hex.value = '#zzzzzz';
        hex.emit('input');
        expect(hex.classList.contains('invalid')).toBe(true);
        expect(el.fill.color).toBe('#0088ff');
        fakeDocument.activeElement = null;
    });
});

/* ==================== 3. 光照 / 特效兼容换色 ==================== */
describe('颜料桶对光照效果、透明特效与光组的兼容', () => {
    function makeLight(id: string, groupId: string): CanvasElement {
        const el = makeRect(id, 0, 0, 80, 80);
        el.blendMode = 'screen';
        el.fill.mode = 'radial';
        el.fill.color = '#fff5cc';
        el.light = { kind: 'spot', role: 'core', mood: 'sun', intensity: 90, feather: 50, gain: 1, groupId };
        applyLightColor(el, '#ffaa00');
        return el;
    }

    it('光照元素保持渐变模式与 stops，不同步为 solid；同 groupId 光组联动换色；none 忽略', () => {
        const a = makeLight('la', 'lg1');
        const b = makeLight('lb', 'lg1');
        const c = makeLight('lc', 'lg2');   // 另一光组不受影响
        state.model.elements.push(a, b, c);

        const beforeMode = a.fill.mode;
        const ok = applyBucketColor(a, 'fill', '#33ccff');
        expect(ok).toBe(true);
        expect(a.fill.mode).toBe(beforeMode);
        expect(a.fill.mode).not.toBe('solid');
        expect(a.fill.color).toBe('#33ccff');
        expect(a.light!.customColor).toBe('#33ccff');
        expect(b.light!.customColor).toBe('#33ccff');   // 同光组成员同步
        expect(c.light!.customColor).toBe('#ffaa00');   // 其他光组不动

        // elementSlotColor 读取 customColor（优先级高于 fill.color / 渐变起始色）
        a.light!.customColor = null;
        expect(elementSlotColor(a, 'fill')).toBe(a.fill.color);
        a.light!.customColor = '#123456';
        expect(elementSlotColor(a, 'fill')).toBe('#123456');

        // none 不覆盖光源
        a.light!.customColor = '#33ccff';
        const fillBefore = JSON.stringify(a.fill);
        expect(applyBucketColor(a, 'fill', 'none')).toBe(false);
        expect(a.fill.mode).toBe(beforeMode);
        expect(a.light!.customColor).toBe('#33ccff');
        expect(JSON.stringify(a.fill)).toBe(fillBefore);
    });

    it('透明特效元素用 applyEffectTint 保模式换色，保留 effectTint 与透明度，none 跳过', () => {
        const el = makeRect('fx', 0, 0, 60, 60);
        el.effectTint = 0.5;
        el.fill.mode = 'linear';
        el.fill.alpha = 0.65;
        el.transparency = { mode: 'linear', start: 0, end: 80, step: 0, angle: 90, posX: 50, posY: 50 };
        state.model.elements.push(el);

        expect(applyBucketColor(el, 'fill', '#ff3366')).toBe(true);
        expect(el.fill.mode).toBe('linear');
        expect(el.fill.color).toBe('#ff3366');
        expect(el.fill.alpha).toBeCloseTo(0.65);
        expect(el.effectTint).toBe(0.5);
        expect(el.fill.stops.length).toBe(2);
        expect(el.fill.stops[0].color).not.toBe('#ff3366');   // 高光为混白派生色

        const snapshot = JSON.stringify(el.fill);
        expect(applyBucketColor(el, 'fill', 'none')).toBe(false);
        expect(JSON.stringify(el.fill)).toBe(snapshot);
    });
});

/* ==================== 4. 小图形 / 多边形 / 圆形 / 文本边缘命中 ==================== */
describe('颜料桶边缘命中精准度', () => {
    it('小图形与缩小缩放下的内向边缘厚度不超过短边 1/4，中心区域仍判定为填充', () => {
        const small = makeRect('s', 0, 0, 20, 20);
        small.stroke.width = 6;
        // 中心 (10, 10) 距四边均为 10 > swCap(5)，必须命中填充
        expect(bucketDetectTarget(small, 10, 10)).toBe('fill');
        // 距离左边 1px 仍在描边带内
        expect(bucketDetectTarget(small, 1, 10)).toBe('stroke');

        // 超大描边 + 缩小 zoom 下同样不吞掉中心（屏幕坐标 (2.5, 2.5) 对应世界局部 (10, 10)）
        small.stroke.width = 30;
        state.zoom = 0.25;
        expect(bucketDetectTarget(small, 2.5, 2.5)).toBe('fill');
        state.zoom = 1;
    });

    it('描边 align=outside 时向内仅保留极窄命中带（edgePx * 0.5）', () => {
        const el = makeRect('o', 0, 0, 100, 100);
        el.stroke.width = 12;
        el.stroke.align = 'outside';
        // 向内 5px 处超出 edgePx*0.5(=4px) 的极窄内缘带，不应被 12px 外描边误判为描边
        expect(bucketDetectTarget(el, 5, 50)).toBe('fill');
        // 紧贴内缘 1px 仍可识别
        expect(bucketDetectTarget(el, 1, 50)).toBe('stroke');
    });

    it('圆形用椭圆归一化半径判定：边角外框区域不误判为描边带，轮廓环带判定为描边', () => {
        const c = makeRect('c', 0, 0, 100, 100);
        c.type = 'circle';
        c.stroke.width = 2;
        // 外框左上角内侧 (6, 6)：距 bbox 顶边 6px，旧逻辑判 stroke；椭圆归一化半径远大于 1，为轮廓之外非边缘带
        // 圆心 (50, 50)：必为填充
        expect(bucketDetectTarget(c, 50, 50)).toBe('fill');
        // 椭圆顶边中点附近 (50, 3)：距轮廓约 3px，在描边命中带内
        expect(bucketDetectTarget(c, 50, 3)).toBe('stroke');
        // 45° 对角线方向：bbox 内侧距左/上边 15px 处 (15, 15) 其实远在椭圆外（rNorm≈0.99? 计算 (35/50,35/50) → 距轮廓约 0px）
        // 取椭圆对角方向 (26, 26)：rNorm = hypot(24/50,24/50)=0.678，距轮廓 (1-0.678)*50≈16px > sw(10) → 填充
        expect(bucketDetectTarget(c, 26, 26)).toBe('fill');
        expect(bucketDetectTarget(c, 4, 50)).toBe('stroke');
    });

    it('三角形/多边形按到各轮廓边的最短距离判定，而不是外框矩形四边', () => {
        const tri = makeRect('t', 0, 0, 100, 100);
        tri.type = 'triangle';
        tri.stroke.width = 2;
        // (20, 6)：距外框顶边仅 6px（旧逻辑判描边），但距三角形斜边 2x+y=100 约 24px → 应为填充/内部逻辑而非贴边
        expect(bucketDetectTarget(tri, 20, 6)).toBe('fill');
        // (25, 50)：正落在斜边 2x+y=100 上 → 描边
        expect(bucketDetectTarget(tri, 25, 50)).toBe('stroke');
        // (50, 80)：三角形内部深处 → 填充
        expect(bucketDetectTarget(tri, 50, 80)).toBe('fill');
    });

    it('text 类型在颜料桶下统一返回 fill，与实际改色一致', () => {
        const t = makeRect('txt', 0, 0, 120, 40);
        t.type = 'text';
        t.text = { fontFamily: '', fontSize: 20, bold: false, italic: false, align: 'left', lineHeight: 1.2, letterSpacing: 0, runs: [] } as unknown as CanvasElement['text'];
        expect(bucketDetectTarget(t, 2, 2)).toBe('fill');
        expect(bucketDetectTarget(t, 60, 20)).toBe('fill');
        expect(bucketDetectTarget(t, 2, 2, { shiftKey: true })).toBe('fill');
    });
});

/* ==================== 5. 描边弹窗完善 ==================== */
describe('弹窗描边粗细与对齐提示', () => {
    it('0px 描边时提示区明确提示对齐差异需调大粗细，调宽后调用 drawMeasure 并恢复提示', () => {
        const el = makeRect('a');
        el.stroke.width = 0;
        state.model.elements.push(el);
        state.selection = [el.id];
        syncPaintStrokeWidth();
        expect(fakeElements.get('paintPopWidthHint')!.textContent).toBe('当前描边为 0px，调大粗细后可见对齐差异');

        const range = fakeElements.get('paintPopWidthRange')!;
        range.value = '5';
        applyPaintStrokeWidth('range');
        expect(el.stroke.width).toBe(5);
        expect(drawMeasureMock).toHaveBeenCalled();
        expect(fakeElements.get('paintPopWidthHint')!.textContent).not.toContain('0px');
    });

    it('paintPopWidthRange 的 change 事件立即调用 commit()', () => {
        const el = makeRect('a');
        el.stroke.width = 2;
        state.model.elements.push(el);
        state.selection = [el.id];
        bindPaintPopoverControls();
        const range = fakeElements.get('paintPopWidthRange')!;
        range.value = '7';
        range.emit('input');
        range.emit('change');
        expect(el.stroke.width).toBe(7);
        expect(commitMock).toHaveBeenCalled();
    });
});

/* ==================== 6. 吸管：单槽写入、缓存复用、并发补建 ==================== */
describe('吸管工具取色逻辑修复', () => {
    it('pickEyedropperAt 只写入当前激活槽，不破坏另一侧色槽，并在取样范围内复用 sampleCanvas 不重绘', async () => {
        let canvasCount = 0;
        renderModelMock.mockImplementation(async (_scale: number, opts: { bounds: { x: number; y: number; w: number; h: number } }) => {
            canvasCount++;
            return {
                width: Math.round(opts.bounds.w),
                height: Math.round(opts.bounds.h),
                getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray([18, 52, 86, 255]) }) })
            };
        });

        state.tool = 'eyedropper';
        state.bucketSlot = 'stroke';
        setBucketColor('stroke', '#333333');
        setBucketColor('fill', 'none');   // 用户预设“无填充”
        state.bucketSlot = 'stroke';      // setBucketColor 会切激活槽，这里切回 stroke

        // 指针在视口内部（world ≈ 100,100），sampleRect 含外扩 pad 覆盖该点
        await pickEyedropperAt({ clientX: 100, clientY: 100 } as PointerEvent);
        expect(bucketColor('stroke')).toBe('#123456');
        expect(bucketColor('fill')).toBe('none');   // 另一侧“无填充”未被覆盖
        expect(state.bucketSlot).toBe('stroke');
        expect(canvasCount).toBe(1);

        // 再次在取样区域内点击：优先读 sampleCanvas，不触发 buildSampleCanvas(true) 重绘
        state.tool = 'eyedropper';
        await pickEyedropperAt({ clientX: 110, clientY: 120 } as PointerEvent);
        expect(canvasCount).toBe(1);
        expect(bucketColor('stroke')).toBe('#123456');
    });

    it('构建期间视口移动/缩放触发 dirtyRebuild，完成后立即用最新视口补建一次', async () => {
        const resolvers: Array<(c: unknown) => void> = [];
        const seenBounds: Array<{ x: number }> = [];
        renderModelMock.mockImplementation((_scale: number, opts: { bounds: { x: number; y: number } }) => {
            seenBounds.push(opts.bounds);
            return new Promise(resolve => resolvers.push(resolve));
        });
        const makeCanvas = (rgb: [number, number, number], w = 800) => ({
            width: w, height: 800,
            getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray([...rgb, 255]) }) })
        });

        state.tool = 'eyedropper';
        state.bucketSlot = 'fill';
        warmEyedropper();   // 启动第 1 次构建（pending）
        await vi.waitFor(() => expect(renderModelMock).toHaveBeenCalledTimes(1));

        // 构建未完成时移动视口并触发一次点击（force 重建请求被合并为 dirtyRebuild）
        state.pan = { x: 120, y: 0 };
        const clickP = pickEyedropperAt({ clientX: 50, clientY: 50 } as PointerEvent);

        // 完成第 1 次构建 → 应立即触发第 2 次（使用最新视口 bounds）
        resolvers[0](makeCanvas([200, 10, 10], 900));
        await vi.waitFor(() => expect(resolvers.length).toBe(2));
        expect(seenBounds[1].x).not.toBe(seenBounds[0].x);

        resolvers[1](makeCanvas([10, 200, 30], 900));
        await clickP;
        expect(bucketColor('fill')).toBe('#0AC81E');
        releaseEyedropper();
    });

    it('低缩放下取样区域外扩 pad 覆盖放大镜半径（不小于公式下限）', async () => {
        let capturedBounds: { x: number } | null = null;
        renderModelMock.mockImplementation(async (_s: number, opts: { bounds: { x: number } }) => {
            capturedBounds = opts.bounds;
            return { width: 1000, height: 1000, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray([1, 2, 3, 255]) }) }) };
        });
        state.tool = 'eyedropper';
        state.zoom = 0.2;   // 低缩放
        await pickEyedropperAt({ clientX: 0, clientY: 0 } as PointerEvent);
        // tl = clientToWorld(0,0) = (0,0)，pad 至少为 Math.ceil(7.75/0.2)+6 = 45 → bounds.x <= -45
        expect(capturedBounds!.x).toBeLessThanOrEqual(-45);
    });
});

/* ==================== 7. 接线与降级源码校验 ==================== */
describe('其他接线校验', () => {
    it('Alt 吸色后立即刷新颜料桶悬停提示', () => {
        const src = read('../src/interaction.ts');
        const idx = src.indexOf('if (e.altKey) {');
        expect(idx).toBeGreaterThan(-1);
        expect(src.slice(idx, idx + 900)).toContain('updateBucketHover(e);');
    });

    it('浏览器不支持 window.EyeDropper 时 pickScreenColor 降级切入应用内吸管工具', () => {
        const src = read('../src/actions.ts');
        const idx = src.indexOf('async function pickScreenColor()');
        const block = src.slice(idx, idx + 900);
        expect(block).toContain("pickScreenHex(");
        expect(block).toContain("setTool('eyedropper')");
        expect(block).not.toContain("setBucketColor(slot === 'stroke' ? 'fill' : 'stroke', hex)");
        expect(read('../src/screen-picker.ts')).toContain("typeof ED !== 'function'");
    });
});
