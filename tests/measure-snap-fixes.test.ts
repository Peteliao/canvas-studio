import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));
// guides / measure 会间接触碰 DOM 渲染模块，这里只测试其纯几何与纯逻辑部分
vi.mock('../src/guides', () => ({
    guideAxis: (g: { angle: number }) => {
        const m = ((g.angle % 180) + 180) % 180;
        return Math.abs(m) < 1e-6 ? 'h' : Math.abs(m - 90) < 1e-6 ? 'v' : null;
    },
    applyGuideDistance: vi.fn(), applyObjectGuideDistance: vi.fn(),
    currentGuide: () => null, guideSegPath: () => '',
    nearestGuidesToBox: () => [], nearestObjectsToGuide: () => []
}));
vi.mock('../src/render', () => ({ syncElement: vi.fn(), rememberTextAutoMode: vi.fn(), syncElementTransform: vi.fn(), syncElementsTransform: vi.fn() }));
vi.mock('../src/selection', () => ({ toggleSelectionLock: vi.fn(), setSelection: vi.fn() }));
vi.mock('../src/elements', () => ({ moveSelected: vi.fn(), updateGeo: vi.fn() }));
vi.mock('../src/selectiontools', () => ({ setSelectionToolsMeasureRefresh: vi.fn(), syncSelectionTools: vi.fn() }));
vi.mock('../src/rotatemarks', () => ({ refreshRotateMarks: vi.fn(), rotateHandleSeedRects: () => [] }));
vi.mock('../src/lighting', () => ({ syncBoundRimLights: vi.fn() }));
vi.mock('../src/history', () => ({ commit: vi.fn(), scheduleCommit: vi.fn() }));

import '../src/state';
import { state } from '../src/state';
import { buildElement, makeFill } from '../src/model';
import { applyDragSnap } from '../src/snap';
import { alignmentMeasures, measureApplySize, type AlignMeasure } from '../src/measure';
import { measurementOutline } from '../src/measure-geometry';
import { gridDisplayStep, rulerTickStep } from '../src/grid';
import type { CanvasElement, Interaction } from '../src/types';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const mk = (id: string, x: number, y: number, w: number, h: number, z = 1): CanvasElement => {
    const el = buildElement('rect', x, y);
    el.id = id; el.x = x; el.y = y; el.w = w; el.h = h; el.zIndex = z;
    el.fill = makeFill({ enabled: true, mode: 'solid', color: '#3388ff' });
    return el;
};
const aabb = (left: number, top: number, right: number, bottom: number) =>
    ({ left, top, right, bottom, w: right - left, h: bottom - top, cx: (left + right) / 2, cy: (top + bottom) / 2 });

beforeEach(() => {
    state.model.elements = [];
    state.model.guides = [];
    state.selection = [];
    state.settings.snap = false;
    state.settings.grid = false;
    state.settings.gridSize = 20;
    state.geoRatioLocked = false;
    state.isolating = false;
    state.zoom = 1;
});

describe('网格拖动吸附：不发生双倍偏移，X/Y 独立', () => {
    it('单选连续多帧拖动：返回位移以初始坐标为基准，不叠加实时位置', () => {
        const el = mk('a', 23, 37, 40, 40);
        state.model.elements = [el];
        state.selection = [el.id];
        state.settings.snap = true;
        state.settings.grid = true;
        state.settings.gridSize = 20;
        const it: Interaction = {
            kind: 'drag', startX: 0, startY: 0, startBox: aabb(23, 37, 63, 77),
            items: [{ id: el.id, x: 23, y: 37 }]
        };
        if (it.kind !== 'drag') throw new Error('unreachable');
        // 模拟 4 帧拖动：模型位置已被上一帧更新（旧 bug 会用实时 el.x 再 + mx 造成双倍）
        const moves = [3, 12, 26, 39];
        let lastAbsX = 23, lastAbsY = 37;
        moves.forEach((mx, idx) => {
            el.x = 23 + mx; el.y = 37 + mx; // 实时模型位置随帧更新
            const r = applyDragSnap(it, mx, mx);
            const base = it.items[0];
            const expectedMx = Math.round((base.x + mx) / 20) * 20 - base.x;
            const expectedMy = Math.round((base.y + mx) / 20) * 20 - base.y;
            expect(r.mx).toBeCloseTo(expectedMx);
            expect(r.my).toBeCloseTo(expectedMy);
            // 应用位移后的绝对位置落在网格线上
            expect((base.x + r.mx) % 20).toBeCloseTo(0);
            lastAbsX = base.x + r.mx; lastAbsY = base.y + r.my;
        });
        // 终点绝对位置贴合目标位置附近（旧 bug 会跑到 2 倍位移之外）
        expect(Math.abs(lastAbsX - (23 + 39))).toBeLessThanOrEqual(10);
        expect(Math.abs(lastAbsY - (37 + 39))).toBeLessThanOrEqual(10);
    });

    it('X 轴命中参考线、Y 轴未命中时：X 用参考线、Y 独立吸附网格', () => {
        const other = mk('other', 752, 600, 48, 40); // 右边缘 = 800（与画布宽 800 形成 X 参考线）
        const el = mk('m', 750, 203, 48, 40);        // 右边缘 = 798，离 800 差 2 → X 命中参考线
        state.model.elements = [other, el];
        state.selection = [el.id];
        state.model.canvas.w = 800; state.model.canvas.h = 800;
        state.settings.snap = true; state.settings.grid = true; state.settings.gridSize = 20;
        const it: Interaction = { kind: 'drag', startX: 0, startY: 0, items: [{ id: el.id, x: 750, y: 203 }] };
        if (it.kind !== 'drag') throw new Error('unreachable');
        const r = applyDragSnap(it, 0, 0);
        // X：参考线 800 - 右边缘(798) = +2；Y：无参考线 → 网格 203→200 即 my=-3
        expect(r.mx).toBeCloseTo(2);
        expect(r.my).toBeCloseTo(-3);
        expect(r.guides.some(g => g.vertical)).toBe(true);
    });

    it('多选网格吸附按选区 start.left + mx / start.top + my 对齐', () => {
        const a = mk('a', 23, 31, 40, 40), b = mk('b', 80, 60, 40, 40);
        state.model.elements = [a, b];
        state.selection = [a.id, b.id];
        state.settings.snap = true; state.settings.grid = true; state.settings.gridSize = 20;
        const it: Interaction = {
            kind: 'drag', startX: 0, startY: 0,
            items: [{ id: a.id, x: 23, y: 31 }, { id: b.id, x: 80, y: 60 }]
        };
        if (it.kind !== 'drag') throw new Error('unreachable');
        const r = applyDragSnap(it, 2, 3);
        // X：start.left=23 + mx2 = 25 → 对齐网格 20 → 最终绝对 left = 20（r.mx = -3）
        expect(23 + r.mx).toBeCloseTo(20);
        // Y：start.top=31 + my3 = 34 → 对齐网格 40 → 最终绝对 top = 40（r.my = +9）
        expect(31 + r.my).toBeCloseTo(40);
    });

    it('普通拖动源不发射内部 4 个黄金分割交叉点', () => {
        const src = read('../src/snappoints.ts');
        expect(src).toContain('if (goldenCross) GOLDEN.forEach(kx => GOLDEN.forEach(ky => add(w * kx, h * ky');
        expect(src).toContain('export function selectionSnapPoints(items: SnapSourceItem[], goldenCross = false)');
    });
});

describe('alignmentMeasures：同行顶底、同列左右', () => {
    it('同一水平行（并排）元素计算 top / bottom 顶底对齐差', () => {
        // A 在 (100,100)-(200,180)，B 在其右侧且顶边 92、底边 192：top 差 -8、bottom 差 -12，top 更小
        const b = mk('B', 320, 92, 100, 100);
        const al = alignmentMeasures(aabb(100, 100, 200, 180), [b], []);
        const h = al.find(a => a.edge === 'top' || a.edge === 'bottom')!;
        expect(h).toBeDefined();
        expect(h.edge).toBe('top');
        expect(h.delta).toBeCloseTo(8); // 100 - 92
    });

    it('同一水平行顶边未对齐但底边完全对齐时报告底边对齐（0）', () => {
        // A 底边 200，B 底边 200（差值 0 更小）；B 顶 120 → top 差 -20
        const b = mk('B', 320, 120, 100, 80);
        const al = alignmentMeasures(aabb(100, 100, 200, 200), [b], []);
        const h = al.find(a => a.edge === 'top' || a.edge === 'bottom')!;
        expect(h.edge).toBe('bottom');
        expect(h.delta).toBeCloseTo(0);
    });

    it('同一垂直列（上下堆叠）元素计算 left / right 左右对齐差', () => {
        // B 在 A 正下方，左边缘偏右 8（差值更小）、右边缘偏右 12
        const b = mk('B', 108, 300, 104, 80);
        const al = alignmentMeasures(aabb(100, 100, 200, 200), [b], []);
        const v = al.find(a => a.edge === 'left' || a.edge === 'right')!;
        expect(v).toBeDefined();
        expect(v.edge).toBe('left');
        expect(v.delta).toBeCloseTo(-8); // 100 - 108
    });

    it('并排与堆叠邻居同时存在时各选其类', () => {
        const rowNeighbor = mk('row', 300, 105, 100, 90);  // 水平行邻居
        const colNeighbor = mk('col', 96, 300, 100, 100);   // 垂直列邻居
        const al: AlignMeasure[] = alignmentMeasures(aabb(100, 100, 200, 200), [rowNeighbor, colNeighbor], []);
        const by: Record<string, AlignMeasure> = {};
        al.forEach(a => { by[a.edge] = a; });
        expect(by.top?.otherId).toBe('row');
        expect(by.left?.otherId).toBe('col');
        expect(by.left.delta).toBeCloseTo(4); // 100 - 96
    });
});

describe('measurementOutline：旋转圆与曲线不虚大', () => {
    it('45° 旋转圆的外接尺寸约等于直径，不虚大 √2 倍', () => {
        const c = mk('c', 100, 100, 200, 200);
        c.type = 'circle';
        c.rotation = 45;
        const out = measurementOutline(c);
        expect(out.bounds.w).toBeGreaterThan(197);
        expect(out.bounds.w).toBeLessThan(203);
        expect(out.bounds.h).toBeGreaterThan(197);
        expect(out.bounds.h).toBeLessThan(203);
        // 未旋转参考（无旋转时应接近 200×200）
        c.rotation = 0;
        expect(measurementOutline(c).bounds.w).toBeLessThan(202);
    });

    it('旋转曲线使用贝塞尔极值而非矩形外框四角', () => {
        const c = buildElement('curve', 0, 0);
        c.type = 'curve'; c.id = 'cv'; c.w = 200; c.h = 200; c.rotation = 45;
        // 细弯曲线，长度远大于其厚度
        c.curve!.nodes = [
            { x: 0, y: 0.5, ix: 0, iy: 0.5, ox: 0.33, oy: 0.5, t: 'smooth' },
            { x: 1, y: 0.5, ix: 0.66, iy: 0.5, ox: 1, oy: 0.5, t: 'smooth' }
        ];
        const out = measurementOutline(c);
        // 45° 旋转一条水平细线：外接框应为旋转后的斜线盒（约 141×141），而不是外框四角的 283×283
        expect(out.bounds.w).toBeLessThan(170);
    });
});

describe('measureApplySize 多选比例锁与标尺 / 网格步长', () => {
    it('多选未锁定时只缩放指定轴，锁定比例时两轴同步缩放', () => {
        const a = mk('a', 100, 100, 100, 100), b = mk('b', 200, 100, 100, 100);
        state.model.elements = [a, b];
        state.selection = [a.id, b.id];
        // 未锁定：改 W 到 300（s=1.5），H 保持 100
        state.geoRatioLocked = false;
        measureApplySize('w', 300);
        expect(a.w).toBeCloseTo(150);
        expect(a.h).toBeCloseTo(100);
        // 锁定比例：改 H 到 200，W 按比例同步
        state.geoRatioLocked = true;
        measureApplySize('h', 200);
        expect(a.h).toBeCloseTo(200);
        expect(a.w).toBeCloseTo(300); // 按 H 比例 s=2 缩放原 w=150 → 300
    });

    it('tagVal 与 measureNum 传入精确值供 Esc 无损回退', () => {
        const src = read('../src/measure.ts');
        expect(src).toContain('return measureNum(d, valuePx, apply, label, title, valuePx, unit);');
        expect(src).toContain('const open = () => openMeasureEditor(s, exact, apply, label, unit);');
        expect(src).toContain('if (Math.min(wA.y, wB.y) < 12 || Math.max(wA.y, wB.y) > vh - 12)');
    });

    it('标尺步长为 1-2-5 系列且主刻度屏幕间距在 50–120px，网格抽稀为整数倍', () => {
        for (const z of [0.1, 0.25, 0.5, 1, 2, 4]) {
            const step = rulerTickStep(z);
            const px = step * z;
            expect(px).toBeGreaterThanOrEqual(49.9);
            expect(px).toBeLessThanOrEqual(120.1);
            const mant = step / Math.pow(10, Math.floor(Math.log10(step)));
            expect([1, 2, 5]).toContainEqual(mant);
        }
        // 小缩放时抽稀步长是 gridSize 的整数倍（保证坐标对齐）
        const gstep = gridDisplayStep(20, 0.1);
        expect(gstep % 20).toBe(0);
        expect(gstep * 0.1).toBeGreaterThanOrEqual(12);
    });

    it('底部状态栏网格为可交互按钮并同步 aria-pressed', () => {
        const html = read('../index.html');
        expect(html).toContain('id="statusGrid" data-act="toggleGrid" aria-pressed="false"');
        expect(html).toContain('<button type="button" class="status-item status-flag" id="statusGrid"');
        const theme = read('../src/theme.ts');
        expect(theme).toContain("gf.setAttribute('aria-pressed', String(!!s.grid));");
    });

    it('辅助线位置输入与归正、拖动捕捉接线正确', () => {
        const guides = read('../src/guides.ts');
        expect(guides).toContain('export function snapGuidePosition');
        expect(guides).toContain('export function orthoAngle');
        expect(guides).toContain("ortho.textContent = '归正';");
        const inter = read('../src/interaction.ts');
        expect(inter).toContain('const snapped = snapGuidePosition(g, gx, gy);');
        expect(inter).toContain('drawSnapGuides(snapped.guides);');
    });

    it('layers / elements 移动后同步轮廓逆光', () => {
        const layers = read('../src/layers.ts');
        expect(layers).toContain('syncRimLights(moved.map(el => el.id));');
        expect(layers).toContain('import(\'./lighting\')');
        const els = read('../src/elements.ts');
        expect(els).toContain('syncBoundRimLights(els.map(e => e.id));');
    });
});
