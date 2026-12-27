import { beforeEach, describe, expect, it } from 'vitest';
import { installFakeDom, FakeElement } from './fake-dom';
import { state } from '../src/state';
import { buildElement } from '../src/model';

installFakeDom();

type MutableChildren = { children: FakeElement[] };

function closedCurve() {
    const el = buildElement('curve', 10, 20);
    el.w = 200; el.h = 150;
    el.curve = {
        nodes: [
            { x: 0, y: 0, ix: 0, iy: 0, ox: 0.3, oy: 0, t: 'smooth' },
            { x: 1, y: 0, ix: 0.7, iy: 0, ox: 1, oy: 0.3, t: 'smooth' },
            { x: 1, y: 1, ix: 1, iy: 0.7, ox: 0.7, oy: 1, t: 'smooth' },
            { x: 0, y: 1, ix: 0.3, iy: 1, ox: 0, oy: 0.7, t: 'smooth' }
        ],
        closed: true, filled: true, strokeOn: true
    };
    return el;
}

/** 构造与真实浏览器一致的曲线 DOM：defs 内 clipPath 也含 <path>，位于可见路径之前 */
function curveDom() {
    const d = new FakeElement('d', 'div');
    const cv = new FakeElement('', 'svg'); cv.className = 'curve-svg';
    const defs = new FakeElement('', 'defs');
    Object.defineProperty(defs, 'innerHTML', {
        get: () => '',
        set: (html: string) => {
            (defs as unknown as MutableChildren).children = [];
            if (html.includes('<clipPath')) {
                const clip = new FakeElement('', 'clipPath');
                clip.appendChild(new FakeElement('', 'path'));
                defs.appendChild(clip);
            }
        }
    });
    cv.appendChild(defs);
    const path = new FakeElement('', 'path'); path.className = 'curve-path';
    cv.appendChild(path);
    d.appendChild(cv);
    const guides = new FakeElement('', 'svg'); guides.className = 'curve-guides';
    d.appendChild(guides);
    const holder = new FakeElement('', 'div'); holder.className = 'curve-nodes';
    d.appendChild(holder);
    return { d, cv, defs, path };
}

beforeEach(() => {
    state.assets = {};
    state.nodeSel = null;
});

describe('闭合曲线置入图片的 DOM 同步（意外错误修复）', () => {
    it('clipPath 内的 <path> 不会导致 insertBefore 抛 NotFoundError，且可见路径正确更新', async () => {
        const { syncCurveNode } = await import('../src/render');
        const el = closedCurve();
        el.image = { assetId: 'a1', originalAssetId: 'a1', crop: null };
        state.assets = { a1: 'data:image/png;base64,AA==' };
        const { d, cv, path } = curveDom();

        expect(() => syncCurveNode(el, d as unknown as HTMLDivElement, 150)).not.toThrow();

        const image = cv.querySelector('image.curve-image');
        expect(image).not.toBeNull();
        expect(cv.children.indexOf(image!) + 1).toBe(cv.children.indexOf(path));
        expect(image!.getAttribute('href')).toBe('data:image/png;base64,AA==');
        expect(image!.getAttribute('clip-path')).toBe('url(#cim_' + el.id + ')');
        expect(path.getAttribute('d')).toMatch(/^M/);
        expect(path.getAttribute('fill')).toBe('none');
        expect(path.getAttribute('stroke-width')).toBe(String(el.line!.width));
    });
});

describe('图片编辑弹窗的形状轮廓预览（cropShapeOverlay）', () => {
    it('钢笔闭合三角形输出同一坐标系的贝塞尔轮廓，开放曲线与矩形/圆不叠加形状', async () => {
        const { cropShapeOverlay } = await import('../src/cropper');
        const curve = closedCurve();
        const overlay = cropShapeOverlay(curve);
        expect(overlay).not.toBeNull();
        expect(overlay!.w).toBe(200);
        expect(overlay!.h).toBe(150);
        expect(overlay!.d).toMatch(/^M/);
        expect(overlay!.d).toMatch(/Z$/);

        curve.curve!.closed = false;
        expect(cropShapeOverlay(curve)).toBeNull();
        expect(cropShapeOverlay(buildElement('rect', 0, 0))).toBeNull();
        expect(cropShapeOverlay(buildElement('circle', 0, 0))).toBeNull();
    });

    it('多边形形状输出对应轮廓路径', async () => {
        const { cropShapeOverlay } = await import('../src/cropper');
        const tri = buildElement('triangle', 0, 0);
        const overlay = cropShapeOverlay(tri);
        expect(overlay).not.toBeNull();
        expect(overlay!.d.match(/L/g)?.length).toBe(2);
        expect(overlay!.d).toMatch(/Z$/);
    });
});
