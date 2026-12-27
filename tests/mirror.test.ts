// 先完成 state 初始化，避免 model→utils→state 循环在入口处提前求值 defaultModel
import '../src/state';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { elementFrameToWorld, elementLocalToWorld, elementWorldToLocal, getAABB } from '../src/geometry';
import { mirrorElementThroughAxis } from '../src/mirror-geometry';
import type { MirrorAxis } from '../src/mirror-geometry';
import { validateElement } from '../src/model';
import type { CanvasElement, Point } from '../src/types';

const element = (extra: Record<string, unknown> = {}): CanvasElement => ({
    id: 'el', type: 'rect', name: 'rect', x: 100, y: 80, w: 100, h: 60,
    rotation: 0, skewX: 0, skewY: 0, pivotX: 0.5, pivotY: 0.5,
    flipX: false, flipY: false, visible: true, locked: false,
    line: null, stroke: { width: 0, align: 'center' },
    shadow: { enabled: false, x: 0, y: 0, blur: 0 },
    ...extra
} as CanvasElement);

const reflect = (p: Point, axis: MirrorAxis): Point => {
    const rad = axis.angle * Math.PI / 180;
    const c2 = Math.cos(2 * rad), s2 = Math.sin(2 * rad);
    const dx = p.x - axis.x, dy = p.y - axis.y;
    return { x: axis.x + dx * c2 + dy * s2, y: axis.y + dx * s2 - dy * c2 };
};

describe('内容翻转几何', () => {
    it('旋转 + 倾斜 + 自定义枢轴下，世界与局部坐标往返一致', () => {
        for (const [flipX, flipY] of [[true, false], [false, true], [true, true]]) {
            const el = element({ rotation: 25, skewX: 12, skewY: -7, pivotX: 0.3, pivotY: 0.7, flipX, flipY });
            for (const [lx, ly] of [[0, 0], [100, 0], [0, 60], [100, 60], [37, 19]]) {
                const back = elementWorldToLocal(el, elementLocalToWorld(el, lx, ly));
                expect(back.x).toBeCloseTo(lx, 6);
                expect(back.y).toBeCloseTo(ly, 6);
            }
        }
    });

    it('镜像围绕元素框中心，选框角点集合与 AABB 保持不变', () => {
        const plain = element({ rotation: 25, skewX: 12, skewY: -7 });
        const flipped = element({ rotation: 25, skewX: 12, skewY: -7, flipX: true, flipY: true });
        expect(getAABB(flipped)).toEqual(getAABB(plain));
        // 手柄坐标不参与内容镜像
        expect(elementFrameToWorld(flipped, 0, 0)).toEqual(elementFrameToWorld(plain, 0, 0));
        expect(elementFrameToWorld(flipped, 100, 60)).toEqual(elementFrameToWorld(plain, 100, 60));
        // 内容角点被映射到对侧
        expect(elementLocalToWorld(flipped, 0, 0).x).toBeCloseTo(elementFrameToWorld(plain, 100, 60).x, 6);
        expect(elementLocalToWorld(flipped, 0, 0).y).toBeCloseTo(elementFrameToWorld(plain, 100, 60).y, 6);
    });

    it('模型校验补全并清洗 flip 标记', () => {
        const raw = { id: 'chk', type: 'rect', flipX: true, flipY: 'yes' } as unknown as CanvasElement;
        const el = validateElement(raw);
        expect(el.flipX).toBe(true);
        expect(el.flipY).toBe(false);
        expect(validateElement({ id: 'chk2', type: 'rect' } as unknown as CanvasElement).flipX).toBe(false);
    });
});

describe('沿轴镜像几何', () => {
    it('内容点反射到轴的另一侧（旋转 + 倾斜 + 偏移枢轴）', () => {
        const axis: MirrorAxis = { x: 320, y: 210, angle: 37 };
        const el = element({ rotation: 18, skewX: 12, skewY: -7, pivotX: 0.4, pivotY: 0.6 });
        const probes = [[0, 0], [100, 0], [0, 60], [100, 60], [37, 19]];
        const expected = probes.map(([lx, ly]) => reflect(elementLocalToWorld(el, lx, ly), axis));
        mirrorElementThroughAxis(el, axis);
        probes.forEach(([lx, ly], i) => {
            const p = elementLocalToWorld(el, lx, ly);
            expect(p.x).toBeCloseTo(expected[i].x, 1);
            expect(p.y).toBeCloseTo(expected[i].y, 1);
        });
        expect(el.flipY).toBe(true);
        expect(el.rotation).toBeCloseTo((2 * 37 - 18) % 360, 6);
    });

    it('同一轴连续镜像两次复原原始几何', () => {
        const axis: MirrorAxis = { x: 150, y: -40, angle: -112 };
        const el = element({ rotation: 33, skewX: -14, skewY: 9, pivotX: 0.2, pivotY: 0.8 });
        const before = { ...el };
        mirrorElementThroughAxis(el, axis);
        mirrorElementThroughAxis(el, axis);
        expect(el.x).toBeCloseTo(before.x, 1);
        expect(el.y).toBeCloseTo(before.y, 1);
        expect(el.rotation).toBeCloseTo(before.rotation, 6);
        expect(el.skewX).toBeCloseTo(before.skewX, 6);
        expect(el.skewY).toBeCloseTo(before.skewY, 6);
        expect(el.flipX).toBe(before.flipX);
        expect(el.flipY).toBe(before.flipY);
    });
});

const readSrc = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('镜像轴悬停捕捉', () => {
    it('待命阶段未点击时悬停即可预览捕捉点', () => {
        const mirror = readSrc('../src/mirror.ts');
        const interaction = readSrc('../src/interaction.ts');
        expect(mirror).toMatch(/export function previewMirrorSnap\(e: PointerEvent\)[\s\S]{0,160}drawMirrorOverlay\(null, snap\)/);
        expect(interaction).toMatch(/state\.mirrorPending\)\s*\{[\s\S]{0,160}previewMirrorSnap\(e\)/);
    });
});

describe('两次点击定轴镜像', () => {
    it('首次点击松手仅确认起点，第二次点击确定终点并直接用虚线预览镜像轮廓', () => {
        const mirror = readSrc('../src/mirror.ts');
        const interaction = readSrc('../src/interaction.ts');
        expect(mirror).toMatch(/phase: 'start'/);
        expect(mirror).toMatch(/export function captureMirrorEnd\(e: PointerEvent\)/);
        expect(interaction).toMatch(/it\.phase === 'start' && e\?\.type === 'pointerup'/);
        expect(interaction).toMatch(/captureMirrorEnd\(e\)/);
        expect(mirror).toMatch(/mirror-ghost-layer/);
        expect(mirror).toMatch(/mirror-guide-seg/);
        expect(mirror).toMatch(/仅用于虚线预览，不写入模型/);
        // 预览阶段原件不移动，终点仍应能捕捉被镜像物件自身的特征点
        expect(mirror).not.toMatch(/const ignored = new Set\(it\.items\.map/);
    });
});
