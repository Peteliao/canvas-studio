import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    QR_DEMO_URL, QR_MAX_TEXT, QrMatrix, buildQrScene, matrixBlockContours, matrixConnectedComponents,
    qrBlockContours, qrMatrix, qrPathData, qrSceneToSvg, qrSvgDataURL, qrSvgMarkup, withXmlDeclaration
} from '../src/qr-core';
import type { GridCell, QrPathNode, QrPrimitive, QrVectorScene } from '../src/qr-core';
import {
    analyzePixels, arcToCubicNodes, buildAdaptiveFieldAndBin, buildWeChatSNodes, computeDistanceTransform,
    computeRingCircularity, createSamplePosterPixels, createSampleWxacodePixels, createTinyDotWxacodePixels,
    detectAllCodesPixels, detectQrFindersAndOrder, estimateQrModuleCount, findAllConcentricRingLocators, findSquareFinderCandidates,
    fitCircleLeastSquares, fitCurvedCapsuleNodes, fitMiniProgramOuterBadge, knockoutCircleWithStroke, rasterizeQrMatrix, ringToSmoothNodes, rdpSimplify,
    sampleQrMatrix, sampleQrMatrixAnchored, taubinSmooth, vectorizeCenterLogoCircle, vectorizeImage, zhangSuenThin
} from '../src/qr-vectorize';

const polyArea = (ring: readonly [number, number][]): number => {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    return Math.abs(a / 2);
};

const bbox = (ring: readonly [number, number][]) => {
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), minX: Math.min(...xs), minY: Math.min(...ys) };
};

const isOuterRing = (outer: [number, number][], w: number, h: number): boolean => {
    const b = bbox(outer);
    return outer.length === 4 && b.w === w && b.h === h;
};

describe('qr core', () => {
    it('builds a square module matrix with finder patterns', () => {
        const m = qrMatrix('hello canvas')!;
        expect(m).not.toBeNull();
        expect(m.size % 4).toBe(1);
        expect(m.cells).toHaveLength(m.size);
        expect(m.cells[0]).toHaveLength(m.size);
        expect(m.cells[0][0]).toBe(true);
        expect(m.cells[0][m.size - 1]).toBe(true);
        expect(m.cells[m.size - 1][0]).toBe(true);
    });

    it('is deterministic and honours error-correction levels', () => {
        const a = qrMatrix('https://example.com', 'M')!;
        const b = qrMatrix('https://example.com', 'M')!;
        expect(a.size).toBe(b.size);
        expect(a.cells).toEqual(b.cells);
        const h = qrMatrix('https://example.com', 'H')!;
        expect(h.size).toBeGreaterThanOrEqual(a.size);
    });

    it('rejects empty and oversized payloads', () => {
        expect(qrMatrix('   ')).toBeNull();
        expect(qrMatrix('x'.repeat(QR_MAX_TEXT + 1))).toBeNull();
    });

    it('merges dark runs into a compact path', () => {
        const m = qrMatrix('hello')!;
        const d = qrPathData(m);
        expect(d.startsWith('M0 0h7v1h-7z')).toBe(true);
        expect(d.endsWith('z')).toBe(true);
        expect(d).not.toContain('NaN');
    });

    it('emits standalone svg markup and data urls', () => {
        const m = qrMatrix('hello')!;
        const svg = qrSvgMarkup(m, '#112233', 3);
        const box = m.size + 6;
        expect(svg).toContain(`viewBox="0 0 ${box} ${box}"`);
        expect(svg).toContain('fill="#112233"');
        expect(svg).toContain('translate(3 3)');
        const url = qrSvgDataURL(m);
        expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
        expect(decodeURIComponent(url.split(',')[1])).toContain('<svg');
    });
});

describe('4-连通域拆块与孔洞轮廓', () => {
    it('斜角仅顶点相接的模块属于不同连通域且轮廓不粘连', () => {
        const grid = [[true, false], [false, true]];
        const comps = matrixConnectedComponents(grid);
        expect(comps).toHaveLength(2);
        const blocks = matrixBlockContours(grid);
        expect(blocks).toHaveLength(2);
        for (const b of blocks) {
            expect(b.holes).toHaveLength(0);
            expect(polyArea(b.outer)).toBe(1);
        }
    });

    it('四向共享边相连的格子属于同一连通域', () => {
        const grid = [[true, true, false], [false, true, true]];
        expect(matrixConnectedComponents(grid)).toHaveLength(1);
        const blocks = matrixBlockContours(grid);
        expect(blocks).toHaveLength(1);
        expect(polyArea(blocks[0].outer) - blocks[0].holes.reduce((s, r) => s + polyArea(r), 0)).toBe(4);
    });

    it('回字框外环与孔洞分离，孔洞环坐标精确', () => {
        const ring3x3 = [[true, true, true], [true, false, true], [true, true, true]];
        const blocks = matrixBlockContours(ring3x3);
        expect(blocks).toHaveLength(1);
        expect(blocks[0].outer).toHaveLength(4);
        expect(isOuterRing(blocks[0].outer, 3, 3)).toBe(true);
        expect(blocks[0].holes).toHaveLength(1);
        expect(isOuterRing(blocks[0].holes[0], 1, 1)).toBe(true);
        expect(bbox(blocks[0].holes[0])).toMatchObject({ minX: 1, minY: 1 });
    });

    it('标准 QR 的 3 个回字定位外框（带 5×5 孔洞）与 3 个 3×3 中心芯各自独立成块', () => {
        const m = qrMatrix('https://example.com/connected-components', 'M')!;
        const blocks = qrBlockContours(m);
        const finders = blocks.filter(b => isOuterRing(b.outer, 7, 7) && b.holes.length === 1 && isOuterRing(b.holes[0], 5, 5));
        const centers = blocks.filter(b => isOuterRing(b.outer, 3, 3) && b.holes.length === 0);
        expect(finders).toHaveLength(3);
        expect(centers).toHaveLength(3);

        // 面积守恒：所有块的外环减孔洞之和严格等于深色模块数（证明无重叠缝隙、无丢洞）
        const darkCount = m.cells.flat().filter(Boolean).length;
        const netArea = blocks.reduce((s, b) => s + polyArea(b.outer) - b.holes.reduce((h, r) => h + polyArea(r), 0), 0);
        expect(netArea).toBe(darkCount);
    });

    it('复杂矩阵轮廓坐标均为整数网格且共线点已合并', () => {
        const m = qrMatrix('复杂中文编码测试 🚀 1234567890', 'H')!;
        const blocks = matrixBlockContours(m.cells);
        for (const b of blocks) {
            for (const ring of [b.outer, ...b.holes]) {
                for (const [x, y] of ring) {
                    expect(Number.isInteger(x)).toBe(true);
                    expect(Number.isInteger(y)).toBe(true);
                }
            }
        }
        const darkCount = m.cells.flat().filter(Boolean).length;
        expect(blocks.reduce((s, b) => s + polyArea(b.outer) - b.holes.reduce((h, r) => h + polyArea(r), 0), 0)).toBe(darkCount);
    });
});

describe('生成二维码场景与双出口 SVG', () => {
    it('支持标准连通块 / 圆角方块 / 圆点矩阵三种码点样式', () => {
        const blocks = buildQrScene({ text: 'hello', style: 'blocks' })!;
        expect(blocks.scene.primitives.every(p => p.kind === 'path')).toBe(true);

        const rounded = buildQrScene({ text: 'hello', style: 'rounded' })!;
        expect(rounded.scene.primitives.every(p => p.kind === 'rect' && (p.radius || 0) > 0)).toBe(true);

        const dots = buildQrScene({ text: 'hello', style: 'dots' })!;
        expect(dots.scene.primitives.every(p => p.kind === 'circle')).toBe(true);
        const darkCount = rounded.matrix.cells.flat().filter(Boolean).length;
        expect(rounded.scene.primitives).toHaveLength(darkCount);
        expect(dots.scene.primitives).toHaveLength(darkCount);
    });

    it('前景色 / 透明背景开关 / 背景色 / 留白边距不再写死', () => {
        const custom = buildQrScene({ text: 'color test', color: '#ff3355', bgColor: '#101820', transparent: false, margin: 40 })!;
        expect(custom.scene.bgEnabled).toBe(true);
        const svg = qrSceneToSvg(custom.scene);
        expect(svg).toContain('fill="#101820"');
        expect(svg).toContain('fill="#ff3355"');
        const firstPath = custom.scene.primitives.find(p => p.kind === 'path');
        expect(firstPath).toBeTruthy();
        if (firstPath && firstPath.kind === 'path') {
            expect(Math.min(...firstPath.rings[0].map(n => n.x))).toBe(40);
            expect(Math.min(...firstPath.rings[0].map(n => n.y))).toBe(40);
        }

        const transparent = buildQrScene({ text: 'color test', transparent: true })!;
        expect(transparent.scene.bgEnabled).toBe(false);
        expect(qrSceneToSvg(transparent.scene).startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><path')).toBe(true);
    });

    it('开启独立重绘定位框时输出纯填充 evenodd 路径（外框含孔洞 + 独立内芯，无描边）', () => {
        const res = buildQrScene({ text: 'finder redraw test', style: 'blocks', redrawFinders: true })!;
        const finderRings = res.scene.primitives.filter(p => p.kind === 'path' && p.rings.length === 2);
        const cores = res.scene.primitives.filter(p => p.kind === 'path' && p.rings.length === 1 && p.rings[0].length === 4);
        expect(finderRings).toHaveLength(3);
        expect(cores.length).toBeGreaterThanOrEqual(3);
        expect(res.scene.primitives.some(p => p.kind === 'rect' && p.fill === 'none')).toBe(false);
        const svg = qrSceneToSvg(res.scene);
        expect(svg).not.toContain('stroke=');
        expect(svg).toContain('fill-rule="evenodd"');
    });

    it('纯净 SVG 不包含调试参考线或虚线标注', () => {
        const res = buildQrScene({ text: 'pure svg', style: 'blocks' })!;
        const svg = qrSceneToSvg(res.scene);
        expect(svg.startsWith('<svg ')).toBe(true);
        expect(svg.endsWith('</svg>')).toBe(true);
        expect(svg).not.toContain('stroke-dasharray');
        expect(svg).not.toContain('fill-rule="nonzero"');
        expect(svg).toContain('fill-rule="evenodd"');
    });
});

describe('图片识码转矢量：码型识别与 QR 阶数矩阵重建', () => {
    it('自动区分常规方形二维码（likelyQr=true）与圆形太阳码（likelyQr=false）', () => {
        const m = qrMatrix('https://example.com/type-detect', 'M')!;
        const qrPx = rasterizeQrMatrix(m, 12, 32);
        const qrInfo = analyzePixels(qrPx.data, qrPx.width, qrPx.height);
        expect(qrInfo.likelyQr).toBe(true);
        expect(qrInfo.cornerFill).toBeGreaterThan(0.36);
        expect(qrInfo.detectedHex.toLowerCase()).not.toBe('#ffffff');

        for (const theme of ['classic', 'wechat', 'blue'] as const) {
            const wxaPx = createSampleWxacodePixels(theme);
            const wxaInfo = analyzePixels(wxaPx.data, wxaPx.width, wxaPx.height);
            expect(wxaInfo.likelyQr).toBe(false);
            expect(wxaInfo.cornerFill).toBeLessThan(0.36);
        }
    });

    it('基于 1:1:3:1:1 比例估算阶数并吸附 17+4V，支持手动阶数覆盖', () => {
        for (const text of ['hi', 'https://example.com/diag', 'A'.repeat(90)]) {
            const m = qrMatrix(text, 'M')!;
            const px = rasterizeQrMatrix(m, 12, 32);
            const info = analyzePixels(px.data, px.width, px.height);
            const est = estimateQrModuleCount(info.field, info.w, info.h, info.minX, info.minY, info.maxX, info.maxY, 0.5, 0);
            expect(est).toBe(m.size);
            expect((est - 17) % 4).toBe(0);
            expect(estimateQrModuleCount(info.field, info.w, info.h, info.minX, info.minY, info.maxX, info.maxY, 0.5, 33)).toBe(33);
            const sampled = sampleQrMatrix(info, 0.5);
            expect(sampled.order).toBe(m.size);
            for (let r = 0; r < m.size; r++) expect(sampled.matrix[r]).toEqual(m.cells[r]);
        }
    });

    it('QR 识码矢量场景复用连通块拆块并支持回字重绘、圆角与圆点', () => {
        const m = qrMatrix('https://canvas-studio.example/auto-qr', 'M')!;
        const px = rasterizeQrMatrix(m, 10, 30);
        const info = analyzePixels(px.data, px.width, px.height);

        const auto = vectorizeImage(info, { engine: 'auto', logoMode: 'none', qrRedrawFinders: false, qrStyle: 'square' });
        expect(auto.engineUsed).toBe('qr');
        expect(auto.likelyQr).toBe(true);
        expect(auto.order).toBe(m.size);
        expect(auto.scene.primitives.every(p => p.kind === 'path')).toBe(true);
        expect(qrSceneToSvg(auto.scene)).not.toContain('stroke-dasharray');

        const redraw = vectorizeImage(info, { engine: 'qr', logoMode: 'none', qrRedrawFinders: true, qrStyle: 'rounded' });
        expect(redraw.scene.primitives.some(p => p.kind === 'circle')).toBe(false);
        // 7×7 圆角回字外框：纯填充带圆角孔洞闭合曲线，零描边
        const finderRings = redraw.scene.primitives.filter(p => p.kind === 'path' && p.fillRule === 'evenodd' && p.rings.length === 2);
        expect(finderRings).toHaveLength(3);
        expect(finderRings.every(p => p.kind === 'path' && !p.stroke && p.strokeWidth === undefined)).toBe(true);
        expect(redraw.scene.primitives.some(p => p.kind === 'rect' && p.fill !== 'none' && (p.radius || 0) > 0)).toBe(true);
    });
});

describe('太阳码混合重建与通用纯曲线兜底', () => {
    it('识别 3 个同心圆定位点、放射圆点/胶囊、专属标志曲线与圆形 Logo 图层', () => {
        const px = createSampleWxacodePixels('classic');
        const info = analyzePixels(px.data, px.width, px.height);
        const res = vectorizeImage(info, { engine: 'auto', logoMode: 'original', logoHref: 'data:image/png;base64,LOGO' });
        expect(res.engineUsed).toBe('parametric');
        expect(res.likelyQr).toBe(false);

        // 3 个同心圆定位外环：纯填充带内孔闭合贝塞尔曲线（零描边）
        const locRings = res.scene.primitives.filter(p =>
            p.kind === 'path' && p.fillRule === 'evenodd' && p.rings.length === 2 && p.rings.every(r => r.length === 4));
        expect(locRings).toHaveLength(3);
        const dots = res.scene.primitives.filter(p => p.kind === 'circle' && p.fill !== 'none');
        expect(dots.length).toBeGreaterThan(20);
        const capsules = res.scene.primitives.filter(p => p.kind === 'rect' && p.rotation !== undefined);
        expect(capsules.length).toBeGreaterThan(10);
        const emblems = res.scene.primitives.filter(p => p.kind === 'path' || p.kind === 'strokePath');
        expect(emblems.length).toBeGreaterThanOrEqual(1);
        const images = res.scene.primitives.filter(p => p.kind === 'image');
        expect(images).toHaveLength(1);
        if (images[0] && images[0].kind === 'image') {
            expect(images[0].href).toBe('data:image/png;base64,LOGO');
            expect(images[0].round).toBe(true);
        }

        const svg = qrSceneToSvg(res.scene);
        expect(svg).toContain('<circle');
        expect(svg).toContain('<image');
        expect(svg).toContain('clip-path="url(#');
        expect(svg).not.toContain('stroke-dasharray');
    });

    it('胶囊支持导出圆角 rect 或圆头 line', () => {
        const px = createSampleWxacodePixels('blue');
        const info = analyzePixels(px.data, px.width, px.height);
        const asRect = vectorizeImage(info, { engine: 'parametric', primitiveType: 'rect', logoMode: 'blank', detectLocators: false });
        const rectCaps = asRect.scene.primitives.filter(p => p.kind === 'rect');
        expect(rectCaps.length).toBeGreaterThan(10);
        expect(asRect.scene.primitives.filter(p => p.kind === 'line')).toHaveLength(0);

        const asLine = vectorizeImage(info, { engine: 'parametric', primitiveType: 'line', logoMode: 'blank', detectLocators: false });
        const lineCaps = asLine.scene.primitives.filter(p => p.kind === 'line');
        expect(lineCaps.length).toBe(rectCaps.length);
        if (lineCaps[0] && lineCaps[0].kind === 'line') {
            expect(qrSceneToSvg({ ...asLine.scene, primitives: [lineCaps[0]] })).toContain('stroke-linecap="round"');
        }
    });

    it('中心 Logo 五种处理模式输出符合规范', () => {
        const px = createSampleWxacodePixels('classic');
        const info = analyzePixels(px.data, px.width, px.height);
        const run = (logoMode: 'original' | 'none' | 'vector' | 'blank' | 'custom') =>
            vectorizeImage(info, { engine: 'parametric', logoMode, logoHref: logoMode === 'custom' ? 'custom.png' : logoMode === 'original' ? 'orig.png' : null });

        expect(run('none').scene.primitives.some(p => p.kind === 'image')).toBe(false);
        const blank = run('blank');
        expect(blank.scene.primitives.some(p => p.kind === 'image')).toBe(false);
        const blankCircle = blank.scene.primitives.find(p => p.kind === 'circle' && Math.abs(p.cx - blank.scene.width / 2) < 5 && p.fill === blank.scene.bgColor);
        expect(blankCircle).toBeTruthy();

        const vec = run('vector');
        expect(vec.scene.primitives.some(p => p.kind === 'image')).toBe(false);
        // 新版纯矢量中心 Logo：主色完美圆底 <circle> + 弯曲 C 弧开放描边 strokePath + 对比色圆点
        expect(vec.scene.primitives.some(p => p.kind === 'circle')).toBe(true);
        expect(vec.scene.primitives.some(p => p.kind === 'strokePath')).toBe(true);

        const custom = run('custom');
        const ci = custom.scene.primitives.find(p => p.kind === 'image');
        expect(ci && ci.kind === 'image' && ci.href).toBe('custom.png');
    });

    it('纯曲线兜底经 Marching Squares + Taubin + RDP 拟合为三次贝塞尔闭合路径', () => {
        const px = createSampleWxacodePixels('classic');
        const info = analyzePixels(px.data, px.width, px.height);
        const res = vectorizeImage(info, { engine: 'contour', logoMode: 'none' });
        expect(res.engineUsed).toBe('contour');
        expect(res.primitiveCount).toBeGreaterThan(10);
        expect(res.scene.primitives.every(p => p.kind === 'path')).toBe(true);
        const svg = qrSceneToSvg(res.scene);
        expect(svg).toContain('C');
        expect(svg).toContain('fill-rule="evenodd"');
        expect(svg).not.toContain('stroke-dasharray');
    });

    it('曲线拟合节点含有效切线控制柄且 Taubin/RDP 行为稳定', () => {
        const circle: GridCell[] = [];
        for (let i = 0; i < 32; i++) {
            const a = (i / 32) * Math.PI * 2;
            circle.push([Math.cos(a) * 20, Math.sin(a) * 20]);
        }
        const smoothed = taubinSmooth(circle, 4);
        expect(smoothed).toHaveLength(32);
        const simp = rdpSimplify(circle, 0.5);
        expect(simp.length).toBeLessThan(circle.length);
        expect(simp.length).toBeGreaterThan(6);
        const nodes: QrPathNode[] = ringToSmoothNodes(simp, 2, 10, 10);
        expect(nodes.length).toBe(simp.length);
        expect(nodes.some(n => n.ox !== undefined && Math.abs(n.ox - n.x) > 0.01)).toBe(true);
    });

    it('QR 识码开启中心 Logo 保护区时中心模块被留白且 Logo 占位圆输出', () => {
        const m: QrMatrix = qrMatrix('https://example.com/logo-hole', 'H')!;
        const px = rasterizeQrMatrix(m, 12, 30);
        const info = analyzePixels(px.data, px.width, px.height);
        const res = vectorizeImage(info, { engine: 'qr', logoMode: 'blank', logoRadiusPct: 22, qrRedrawFinders: true });
        expect(res.scene.primitives.some(p => p.kind === 'image')).toBe(false);
        expect(res.scene.primitives.some(p => p.kind === 'circle' && p.fill === res.scene.bgColor)).toBe(true);
    });
});

/* =========================================================================
 * 新版算法单元测试：Kåsa 圆拟合 / 圆方排斥 / 多码海报检测 / 圆弧转贝塞尔 / S 曲线徽章真镂空
 * ========================================================================= */

const nodeRingArea = (ring: readonly QrPathNode[]): number => {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
    return Math.abs(a / 2);
};

const cubicAt = (a: QrPathNode, b: QrPathNode, t: number): [number, number] => {
    const c1x = a.ox ?? a.x, c1y = a.oy ?? a.y, c2x = b.ix ?? b.x, c2y = b.iy ?? b.y;
    const m = 1 - t;
    return [
        m * m * m * a.x + 3 * m * m * t * c1x + 3 * m * t * t * c2x + t * t * t * b.x,
        m * m * m * a.y + 3 * m * m * t * c1y + 3 * m * t * t * c2y + t * t * t * b.y
    ];
};

/** 合成一个「实心深色圆饼 + 内部白色 S 曲线圆头镂空」的小程序徽章像素图 */
const makeBadgePixels = (r = 60) => {
    const W = 220, H = 220, cx = 110, cy = 110;
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = 255; }
    // 实心圆饼（抗锯齿边缘）
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            if (d > r + 0.8) continue;
            const a = Math.max(0, Math.min(1, r + 0.5 - d));
            const i = (y * W + x) * 4;
            rgba[i] = Math.round(255 * (1 - a) + 28 * a);
            rgba[i + 1] = Math.round(255 * (1 - a) + 34 * a);
            rgba[i + 2] = Math.round(255 * (1 - a) + 48 * a);
        }
    }
    // 用 buildWeChatSNodes 生成中心线并白色圆头描边镂空
    const sNodes = buildWeChatSNodes(cx, cy, r * 0.25, r * 0.14, 0, 225, false);
    const strokeW = r * 0.1;
    const whiteSeg = (x1: number, y1: number, x2: number, y2: number): void => {
        const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 1.2));
        for (let k = 0; k <= steps; k++) {
            const qx = x1 + (x2 - x1) * k / steps, qy = y1 + (y2 - y1) * k / steps;
            for (let yy = Math.floor(qy - strokeW); yy <= Math.ceil(qy + strokeW); yy++) {
                for (let xx = Math.floor(qx - strokeW); xx <= Math.ceil(qx + strokeW); xx++) {
                    if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
                    const d = Math.hypot(xx + 0.5 - qx, yy + 0.5 - qy);
                    if (d > strokeW / 2 + 0.5) continue;
                    const a2 = Math.max(0, Math.min(1, strokeW / 2 + 0.5 - d));
                    const i = (yy * W + xx) * 4;
                    rgba[i] = Math.round(rgba[i] * (1 - a2) + 255 * a2);
                    rgba[i + 1] = Math.round(rgba[i + 1] * (1 - a2) + 255 * a2);
                    rgba[i + 2] = Math.round(rgba[i + 2] * (1 - a2) + 255 * a2);
                }
            }
        }
    };
    for (let i = 1; i < sNodes.length; i++) {
        const a = sNodes[i - 1], b = sNodes[i];
        let prev = cubicAt(a, b, 0);
        for (let s = 1; s <= 16; s++) {
            const cur = cubicAt(a, b, s / 16);
            whiteSeg(prev[0], prev[1], cur[0], cur[1]);
            prev = cur;
        }
    }
    const field = new Float32Array(W * H);
    const pixels: [number, number][] = [];
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            if (rgba[i] < 128) { field[y * W + x] = 1; pixels.push([x, y]); }
        }
    }
    return { W, H, cx, cy, r, field, pixels };
};

describe('新版算法：Kåsa 圆拟合 / 圆方排斥 / 多码检测', () => {
    it('Kåsa 最小二乘圆拟合精确还原圆心与半径（含微噪声）', () => {
        const cx = 137.5, cy = 88.25, r = 42.75;
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i < 48; i++) {
            const a = (i / 48) * Math.PI * 2;
            const rr = r + ((i % 5) - 2) * 0.06; // ±0.12 的确定性微噪声
            pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
        }
        const fit = fitCircleLeastSquares(pts)!;
        expect(fit).not.toBeNull();
        expect(Math.abs(fit.cx - cx)).toBeLessThan(0.1);
        expect(Math.abs(fit.cy - cy)).toBeLessThan(0.1);
        expect(Math.abs(fit.r - r)).toBeLessThan(0.15);
        expect(fitCircleLeastSquares(pts.slice(0, 4))).toBeNull();
    });

    it('圆度谐波指标严格区分圆环与方形 finder，且定位检测只认圆环不认方形', () => {
        const circlePts: { x: number; y: number }[] = [];
        const squarePts: { x: number; y: number }[] = [];
        for (let i = 0; i < 64; i++) {
            const a = (i / 64) * Math.PI * 2;
            circlePts.push({ x: 50 + Math.cos(a) * 30, y: 50 + Math.sin(a) * 30 });
            // 边长为 60 的正方形轮廓采样
            const t = i / 64 * 4, side = Math.floor(t), f = t - side;
            const p = [[20, 20], [80, 20], [80, 80], [20, 80]][side], q = [[80, 20], [80, 80], [20, 80], [20, 20]][side];
            squarePts.push({ x: p[0] + (q[0] - p[0]) * f, y: p[1] + (q[1] - p[1]) * f });
        }
        const circ = computeRingCircularity(circlePts, 50, 50, 30);
        const sq = computeRingCircularity(squarePts, 50, 50, 30);
        expect(circ.rmsRel).toBeLessThan(0.01);
        expect(circ.harm4Rel).toBeLessThan(0.01);
        expect(sq.rmsRel).toBeGreaterThan(0.05);
        expect(sq.harm4Rel).toBeGreaterThan(0.03);
        expect(sq.maxMinRatio).toBeGreaterThan(1.25);

        // 合成圆环+内点像素场 → 定位检测命中 1 个；7×7 方形回字场 → 定位检测返回 0
        const W = 140, H = 140;
        const field = new Float32Array(W * H), bin = new Uint8Array(W * H);
        const cx = 70, cy = 70, rMid = 30, strokeW = 7, dotR = 8;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            const ring = Math.abs(d - rMid) <= strokeW / 2;
            const dot = d <= dotR;
            if (ring || dot) { field[y * W + x] = 1; bin[y * W + x] = 1; }
        }
        const ringLocs = findAllConcentricRingLocators(bin, field, W, H, 0.5, 18, 90);
        expect(ringLocs.length).toBe(1);
        expect(Math.abs(ringLocs[0].cx - cx)).toBeLessThan(2);
        expect(Math.abs(ringLocs[0].ringMidR - rMid)).toBeLessThan(2.5);

        // 7×7 方形回字（每模块 8px）
        const sField = new Float32Array(W * H), sBin = new Uint8Array(W * H);
        const ox = 42, oy = 42, mod = 8;
        for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
            const dark = r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
            if (!dark) continue;
            for (let yy = 0; yy < mod; yy++) for (let xx = 0; xx < mod; xx++) {
                const i = (oy + r * mod + yy) * W + (ox + c * mod + xx);
                sField[i] = 1; sBin[i] = 1;
            }
        }
        expect(findAllConcentricRingLocators(sBin, sField, W, H, 0.5, 18, 90)).toHaveLength(0);
        const sqCands = findSquareFinderCandidates(sBin, W, H);
        expect(sqCands.length).toBeGreaterThanOrEqual(1);
    });

    it('积分图局部自适应二值化在渐变背景上仍能分离墨量', () => {
        const W = 120, H = 120;
        const data = new Uint8ClampedArray(W * H * 4);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const bg = 120 + Math.round(100 * x / W); // 从左到右 120→220 的渐变底
            const ink = x >= 40 && x < 80 && y >= 40 && y < 80;
            const v = ink ? 30 : bg;
            const i = (y * W + x) * 4;
            data[i] = v; data[i + 1] = v; data[i + 2] = v; data[i + 3] = 255;
        }
        const ad = buildAdaptiveFieldAndBin(data, W, H);
        // 局部自适应只对「比局部邻域明显更暗」的像素判墨：实心块内部与局部均值一致不判墨，边缘（窗口跨亮背景）判墨
        expect(ad.bin[60 * W + 42]).toBe(1); // 深色块左缘（紧邻亮底）
        expect(ad.bin[60 * W + 78]).toBe(1); // 深色块右缘
        expect(ad.bin[10 * W + 10]).toBe(0); // 左上亮背景不是墨
        expect(ad.bin[110 * W + 110]).toBe(0); // 右下亮背景不是墨
    });

    it('双码海报示例自动检出 1 个太阳码 + 1 个常规二维码，位置准确且不重叠', () => {
        const poster = createSamplePosterPixels();
        const codes = detectAllCodesPixels(poster.data, poster.width, poster.height);
        expect(codes).toHaveLength(2);
        const wxa = codes.find(c => c.type === 'wxacode')!;
        const qr = codes.find(c => c.type === 'qr')!;
        expect(wxa).toBeTruthy();
        expect(qr).toBeTruthy();
        // 太阳码真实中心 (250,325)、半径 165 → 检测框应覆盖中心且尺寸接近 330
        expect(wxa.x).toBeLessThan(250);
        expect(wxa.x + wxa.w).toBeGreaterThan(250);
        expect(wxa.w).toBeGreaterThan(280);
        expect(wxa.w).toBeLessThan(400);
        // 常规二维码真实区域 (540,195,260,260) → 检测框应完整覆盖
        expect(qr.x).toBeLessThan(545);
        expect(qr.x + qr.w).toBeGreaterThan(790);
        expect(qr.y).toBeLessThan(200);
        expect(qr.y + qr.h).toBeGreaterThan(445);
        // 两框水平方向不重叠误判
        expect(Math.min(wxa.x + wxa.w, qr.x + qr.w) - Math.max(wxa.x, qr.x)).toBeLessThan(20);
        // 阅读顺序：左侧太阳码在前
        expect(codes[0].type).toBe('wxacode');
    });

    it('双码海报与常规二维码示例均使用项目测试地址生成', () => {
        expect(QR_DEMO_URL).toBe('https://peteliao.github.io/canvas-studio/');
        const m = qrMatrix(QR_DEMO_URL, 'M')!;
        const poster = createSamplePosterPixels();
        const x0 = 540, y0 = 195, size = 260, mod = size / m.size;
        let checked = 0;
        for (let r = 0; r < m.size; r++) {
            for (let c = 0; c < m.size; c++) {
                // 模块中心像素与 QR_DEMO_URL 矩阵一致（避开边缘抗锯齿）
                const x = Math.floor(x0 + (c + 0.5) * mod), y = Math.floor(y0 + (r + 0.5) * mod);
                const dark = poster.data[(y * poster.width + x) * 4] < 128;
                expect(dark).toBe(m.cells[r][c]);
                checked++;
            }
        }
        expect(checked).toBeGreaterThan(100);
        const qrSrc = readFileSync(new URL('../src/qr.ts', import.meta.url), 'utf8');
        expect(qrSrc).toContain('qrMatrix(QR_DEMO_URL');
        expect(qrSrc).not.toContain('canvas-studio.example');
    });
});

describe('新版算法：圆弧转三次贝塞尔 / S 曲线 / 真镂空徽章 / 纯矢量中心 Logo', () => {
    it('圆弧转三次贝塞尔（κ = 4/3·tan(θ/4)）对 90° 与整圆均达亚像素级精度', () => {
        const nodes = arcToCubicNodes(100, 50, 40, 0.3, Math.PI / 2);
        expect(nodes).toHaveLength(2);
        // 首末节点精确落在圆弧端点
        expect(Math.hypot(nodes[0].x - (100 + Math.cos(0.3) * 40), nodes[0].y - (50 + Math.sin(0.3) * 40))).toBeLessThan(1e-6);
        expect(Math.hypot(nodes[1].x - (100 + Math.cos(0.3 + Math.PI / 2) * 40), nodes[1].y - (50 + Math.sin(0.3 + Math.PI / 2) * 40))).toBeLessThan(1e-6);
        let maxErr = 0;
        for (let s = 0; s <= 40; s++) {
            const [px, py] = cubicAt(nodes[0], nodes[1], s / 40);
            maxErr = Math.max(maxErr, Math.abs(Math.hypot(px - 100, py - 50) - 40));
        }
        expect(maxErr).toBeLessThan(40 * 0.001); // < 0.04px

        // 整圆：4 段（每段 90°），5 节点首尾重合，径向误差同样亚像素级
        const full = arcToCubicNodes(0, 0, 100, 0, Math.PI * 2);
        expect(full).toHaveLength(5);
        expect(Math.hypot(full[4].x - full[0].x, full[4].y - full[0].y)).toBeLessThan(1e-4);
        let fullErr = 0;
        for (let i = 1; i < full.length; i++) {
            for (let s = 0; s <= 20; s++) {
                const [px, py] = cubicAt(full[i - 1], full[i], s / 20);
                fullErr = Math.max(fullErr, Math.abs(Math.hypot(px, py) - 100));
            }
        }
        expect(fullErr).toBeLessThan(100 * 0.001);
    });

    it('S 曲线几何：两段 C¹ 圆弧 + 直线脊线，连接点切线连续且落在半径上', () => {
        const cx = 200, cy = 200, rArc = 60, hs = 30;
        const s = buildWeChatSNodes(cx, cy, rArc, hs, 0, 225, false);
        expect(s.length).toBeGreaterThanOrEqual(8);
        // 上弧 225° → 3 段 4 节点；下弧 3 段 4 节点；合计 8 节点
        expect(s).toHaveLength(8);
        const joinTop = s[3], joinBottom = s[4];
        // 脊线两端位于 (cx, cy-hs) 与 (cx, cy+hs)，且接缝处为直线段（出/入柄贴锚点）
        expect(Math.hypot(joinTop.x - cx, joinTop.y - (cy - hs))).toBeLessThan(0.01);
        expect(Math.hypot(joinBottom.x - cx, joinBottom.y - (cy + hs))).toBeLessThan(0.01);
        expect(Math.abs((joinTop.ox ?? 0) - joinTop.x)).toBeLessThan(1e-6);
        expect(Math.abs((joinBottom.ix ?? 0) - joinBottom.x)).toBeLessThan(1e-6);
        // 上弧起点与下弧终点都落在对应圆弧半径上
        expect(Math.abs(Math.hypot(s[0].x - (cx + rArc), s[0].y - (cy - hs)) - rArc)).toBeLessThan(0.01);
        expect(Math.abs(Math.hypot(s[7].x - (cx - rArc), s[7].y - (cy + hs)) - rArc)).toBeLessThan(0.01);
        // 镜像版本起点关于中心对称
        const mirrored = buildWeChatSNodes(cx, cy, rArc, hs, 0, 225, true);
        expect(Math.abs(mirrored[0].x - (2 * cx - s[0].x))).toBeLessThan(0.01);
    });

    it('4:30 圆形徽章拟合生成 polygon-clipping 真镂空 evenodd 路径，badgeStrokeScale 控制粗细', () => {
        const b = makeBadgePixels(60);
        const thin = fitMiniProgramOuterBadge(b.field, b.W, b.H, b.pixels, 0.5, 1, 0, 0, '#1c2230', 0.6);
        const thick = fitMiniProgramOuterBadge(b.field, b.W, b.H, b.pixels, 0.5, 1, 0, 0, '#1c2230', 1.5);
        expect(thin).not.toBeNull();
        expect(thick).not.toBeNull();
        expect(thin!.primitive.kind).toBe('path');
        if (thin!.primitive.kind !== 'path') return;
        expect(thin!.primitive.rings.length).toBeGreaterThanOrEqual(2); // 外圆环 + S 孔洞环
        expect(thin!.primitive.rings[0].length).toBe(4); // 4 节点三次贝塞尔精确外圆（原 72 边形升阶）
        expect(Math.abs(thin!.r - 60)).toBeLessThan(3);
        expect(thin!.iou).toBeGreaterThan(0.55);

        // 粗细倍率生效：1.5× 的镂空孔洞面积显著大于 0.6×
        const holeArea = (r: { primitive: QrPrimitive }): number => {
            if (r.primitive.kind !== 'path') return 0;
            return r.primitive.rings.slice(1).reduce((sum, ring) => sum + nodeRingArea(ring), 0);
        };
        expect(holeArea(thick!)).toBeGreaterThan(holeArea(thin!) * 1.8);

        // 透明背景导出纯 SVG：真镂空 evenodd 路径（无 mask、无白色假描边）
        const scene: QrVectorScene = {
            width: b.W, height: b.H, color: '#1c2230', transparent: true,
            bgColor: '#ffffff', bgRadius: 0, bgEnabled: false, primitives: [thin!.primitive]
        };
        const svg = qrSceneToSvg(scene);
        expect(svg).toContain('fill-rule="evenodd"');
        expect(svg).toContain('fill="#1c2230"');
        expect(svg).not.toContain('<mask');
        expect(svg).not.toContain('stroke=');
        expect(svg).not.toContain('stroke-dasharray');
    });

    it('模糊绿色 4:30 徽章：局部自归一化后外圆不缩水、S 胶囊不顶上限变粗', () => {
        const size = 120, cx = 60, cy = 60, r = 43, trueStR = r * 0.088;
        const alpha = new Float32Array(size * size);
        const sNodes = buildWeChatSNodes(cx, cy, r * 0.28, r * 0.25, 0, 240, false);
        const segs: [number, number, number, number][] = [];
        for (let i = 1; i < sNodes.length; i++) {
            let prev = cubicAt(sNodes[i - 1], sNodes[i], 0);
            for (let s = 1; s <= 12; s++) {
                const cur = cubicAt(sNodes[i - 1], sNodes[i], s / 12);
                segs.push([prev[0], prev[1], cur[0], cur[1]]);
                prev = cur;
            }
        }
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const ac = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(x - cx, y - cy)));
            if (ac <= 0) continue;
            let minD = Infinity;
            for (const [x1, y1, x2, y2] of segs) {
                const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
                const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2)) : 0;
                minD = Math.min(minD, Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)));
            }
            alpha[y * size + x] = ac * (1 - Math.max(0, Math.min(1, trueStR + 0.5 - minD)));
        }
        // 简易高斯模糊（模拟截图模糊）
        let cur = alpha;
        for (let pass = 0; pass < 3; pass++) {
            const tmp = new Float32Array(size * size), nxt = new Float32Array(size * size);
            for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
                let s = 0, c = 0;
                for (let dx = -2; dx <= 2; dx++) {
                    const nx = x + dx; if (nx < 0 || nx >= size) continue;
                    s += cur[y * size + nx]; c++;
                }
                tmp[y * size + x] = s / c;
            }
            for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
                let s = 0, c = 0;
                for (let dy = -2; dy <= 2; dy++) {
                    const ny = y + dy; if (ny < 0 || ny >= size) continue;
                    s += tmp[ny * size + x]; c++;
                }
                nxt[y * size + x] = s / c;
            }
            cur = nxt;
        }
        // 按微信绿 #07c160 对白底的相对 RGB 距离构造 field（平台峰值 ≈ 0.682）
        const greenFieldPeak = Math.hypot(7 - 255, 193 - 255, 96 - 255) / Math.sqrt(3 * 255 * 255);
        const field = new Float32Array(size * size);
        const pixels: [number, number][] = [];
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const v = cur[y * size + x] * greenFieldPeak;
            field[y * size + x] = v;
            if (v >= 0.5) pixels.push([x, y]);
        }
        const res = fitMiniProgramOuterBadge(field, size, size, pixels, 0.5, 1, 0, 0, '#07c160', 1);
        expect(res).not.toBeNull();
        expect(Math.abs(res!.r - r)).toBeLessThan(1.0);
        const estStRRatio = (res!.strokeWidth / 2) / res!.r;
        expect(estStRRatio).toBeGreaterThan(0.075);
        expect(estStRRatio).toBeLessThan(0.100);
    });

    it('小圆点大间隙太阳码识别：3 个圆定位环 + 弯曲胶囊标志 + v8 超采样纯矢量中心 Logo（圆底/圆点/内图标 path）', () => {
        const px = createTinyDotWxacodePixels('classic');
        const info = analyzePixels(px.data, px.width, px.height);
        expect(info.likelyQr).toBe(false);
        const res = vectorizeImage(info, { engine: 'auto', logoMode: 'vector' });
        expect(res.engineUsed).toBe('parametric');
        // 3 个同心圆定位外环：纯填充带内孔闭合贝塞尔曲线（零描边）
        const locRings = res.scene.primitives.filter(p =>
            p.kind === 'path' && p.fillRule === 'evenodd' && p.rings.length === 2 && p.rings.every(r => r.length === 4));
        expect(locRings).toHaveLength(3);
        const cx = res.scene.width / 2, cy = res.scene.height / 2;
        // v8 中心 Logo：绿色圆底 + 白色圆点 + 白色内图标闭合 path（Marching Squares 连续对比度场）
        const isWechatGreen = (c: string): boolean => {
            const m = /^#([0-9a-f]{6})$/i.exec(c);
            if (!m) return false;
            const r = parseInt(m[1].slice(0, 2), 16), g = parseInt(m[1].slice(2, 4), 16), b = parseInt(m[1].slice(4, 6), 16);
            return g > 150 && r < 80 && b < 160 && g > r + 80;
        };
        const logoBg = res.scene.primitives.find(p => p.kind === 'circle' && isWechatGreen(p.fill || '') && Math.abs(p.cx - cx) < 20 && Math.abs(p.cy - cy) < 20);
        expect(logoBg).toBeTruthy();
        const whiteDot = res.scene.primitives.find(p => p.kind === 'circle' && (p.fill || '').toLowerCase() === '#ffffff' && Math.abs(p.cx - cx) < 40 && Math.abs(p.cy - cy) < 40 && (p.r || 0) > 6);
        expect(whiteDot).toBeTruthy();
        const whiteIcon = res.scene.primitives.find(p => p.kind === 'path' && (p.fill || '').toLowerCase() === '#ffffff');
        expect(whiteIcon).toBeTruthy();
        // 4:30 方向独立 S 标志拟合为开放弯曲胶囊（strokePath，圆头描边）
        const emblems = res.scene.primitives.filter(p => p.kind === 'strokePath' || p.kind === 'path');
        expect(emblems.length).toBeGreaterThanOrEqual(2);
        const svg = qrSceneToSvg(res.scene);
        expect(svg).toContain('stroke-linecap="round"');
        expect(svg).not.toContain('stroke-dasharray');
    });

    it('骨架细化 / 距离变换 / 弯曲胶囊：细 S 线被拟合为开放圆头描边节点链', () => {
        // 30×30 中一条宽 5px 的水平线：距离变换中心 ≈ 2.5，Zhang-Suen 细化后为单像素骨架
        const W = 30, H = 30;
        const bin = new Uint8Array(W * H);
        for (let y = 12; y < 17; y++) for (let x = 5; x < 25; x++) bin[y * W + x] = 1;
        const dt = computeDistanceTransform(bin, W, H);
        expect(dt[14 * W + 15]).toBeGreaterThan(2.2);
        expect(dt[14 * W + 15]).toBeLessThan(3.2);
        const skel = zhangSuenThin(bin, W, H);
        let skelCount = 0;
        for (let i = 0; i < skel.length; i++) skelCount += skel[i];
        expect(skelCount).toBeGreaterThan(8);
        expect(skelCount).toBeLessThan(40); // 被细化成单像素中心线
        expect(skel[14 * W + 15]).toBe(1);

        // 弯曲胶囊：合成宽 8px 的 C 字弧，应拟合出圆弧（arc 存在）并给出近似线宽
        const capBin = new Uint8Array(90 * 90);
        for (let y = 0; y < 90; y++) for (let x = 0; x < 90; x++) {
            const d = Math.hypot(x - 45, y - 45);
            const ang = Math.atan2(y - 45, x - 45);
            if (Math.abs(d - 26) <= 4 && ang > -1.2 && ang < 1.8) capBin[y * 90 + x] = 1;
        }
        // 直接验证 fitCurvedCapsuleNodes 把 C 字弧拟合为圆弧（arc=true）+ 近似线宽
        const cap = fitCurvedCapsuleNodes(capBin, 90, 90, 0, 0, 1, 0, 0);
        expect(cap).not.toBeNull();
        expect(!!cap?.arc).toBe(true);
        expect(cap!.strokeWidth).toBeGreaterThan(6);
        expect(cap!.strokeWidth).toBeLessThan(10);
    });

    it('跨软件兼容 SVG：圆角 rect 显式 rx+ry、每个图元显式 fill、XML 声明', () => {
        const rounded = buildQrScene({ text: 'compat svg', style: 'rounded', redrawFinders: true, color: '#123456', bgColor: '#fefefe' })!;
        const svg = qrSceneToSvg(rounded.scene);
        // 所有 rect 显式 rx 与 ry 成对出现
        const rects = svg.match(/<rect[^>]*>/g) || [];
        expect(rects.length).toBeGreaterThan(5);
        for (const r of rects) {
            if (r.includes('rx="')) expect(r).toContain('ry="');
            expect(r).toContain('fill="');
        }
        // 所有 circle / path 显式 fill
        for (const tag of (svg.match(/<(?:circle|path)[^>]*>/g) || [])) {
            expect(tag).toContain('fill="');
        }
        // blocks 模式定位框为纯填充 evenodd path（无描边）
        const blocks = buildQrScene({ text: 'compat svg', style: 'blocks', redrawFinders: true, color: '#123456' })!;
        const blockSvg = qrSceneToSvg(blocks.scene);
        expect(blockSvg).not.toContain('stroke=');
        expect(blockSvg).toContain('fill-rule="evenodd"');
        // 文件下载补充 XML 声明
        const xml = withXmlDeclaration(svg);
        expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg ')).toBe(true);
        expect(withXmlDeclaration(xml)).toBe(xml); // 幂等
    });
});

/* =========================================================================
 * 最新版 `wxacode-svg-studio 最新.html` 对齐测试：
 * v9 三回字定阶 / 间距圆角自动识别 / v8 渐变与圆角徽章 / nonzero 绕向 / 分离半径
 * ========================================================================= */

describe('最新版算法对齐：v9 回字锚定矩阵重建与圆角间距码', () => {
    it('detectQrFindersAndOrder 用三回字中心锁定精确 17+4V 阶数并定 TR/BL 方向', () => {
        for (const payload of ['finder-anchor-21', 'https://example.com/anchor-v9-order-29', 'https://example.com/anchor-v9-order-33-plus-padding']) {
            const m = qrMatrix(payload, 'M')!;
            const px = rasterizeQrMatrix(m, 14, 32);
            const info = analyzePixels(px.data, px.width, px.height);
            const anchor = detectQrFindersAndOrder(info.field, info.w, info.h, 0.5);
            expect(anchor).not.toBeNull();
            expect(anchor!.N).toBe(m.size);
            expect((anchor!.N - 17) % 4).toBe(0);
            // TL 在左上，TR 在右上（x 更大、y 相近），BL 在左下（y 更大、x 相近）
            expect(anchor!.TR.cx).toBeGreaterThan(anchor!.TL.cx);
            expect(anchor!.BL.cy).toBeGreaterThan(anchor!.TL.cy);
            expect(Math.abs(anchor!.TR.cy - anchor!.TL.cy)).toBeLessThan(Math.abs(anchor!.TR.cx - anchor!.TL.cx));
            expect(Math.abs(anchor!.BL.cx - anchor!.TL.cx)).toBeLessThan(Math.abs(anchor!.BL.cy - anchor!.TL.cy));

            const sampled = sampleQrMatrixAnchored(info, 0.5);
            expect(sampled.order).toBe(m.size);
            // 三个 7×7 回字与 1 模块白边完整
            for (const [r0, c0] of [[0, 0], [0, m.size - 7], [m.size - 7, 0]]) {
                for (let dr = 0; dr < 7; dr++) for (let dc = 0; dc < 7; dc++) {
                    const on = dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
                    expect(sampled.matrix[r0 + dr][c0 + dc]).toBe(on);
                }
            }
        }
    });

    it('间距圆角码相邻深色块中点带白缝时自动识别并切换间距圆角方块', () => {
        // 常规标准码（相邻深色块连续）不触发间距检测
        const m = qrMatrix('spaced-rounded-probe', 'M')!;
        const solid = rasterizeQrMatrix(m, 14, 30);
        const solidInfo = analyzePixels(solid.data, solid.width, solid.height);
        expect(sampleQrMatrixAnchored(solidInfo, 0.5).detectedSpacedRounded).toBe(false);

        // 构造每个模块四周留 2px 白缝的圆角方块矩阵（模拟微信好友间距码）
        const mod = 14, gap = 2, pad = 30, N = m.size;
        const W = pad * 2 + N * mod, H = W;
        const rgba = new Uint8ClampedArray(W * H * 4);
        for (let i = 0; i < W * H; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = 255; }
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
            if (!m.cells[r][c]) continue;
            const x0 = pad + c * mod + gap, y0 = pad + r * mod + gap, sz = mod - gap * 2;
            for (let y = y0; y < y0 + sz; y++) for (let x = x0; x < x0 + sz; x++) {
                const i = (y * W + x) * 4;
                rgba[i] = 28; rgba[i + 1] = 34; rgba[i + 2] = 48;
            }
        }
        const info = analyzePixels(rgba, W, H);
        const sampled = sampleQrMatrixAnchored(info, 0.5);
        expect(sampled.detectedSpacedRounded).toBe(true);
        const res = vectorizeImage(info, { engine: 'qr', qrStyle: 'auto', logoMode: 'none', qrRedrawFinders: true });
        expect(res.detail).toContain('圆角间距(自动)');
        expect(res.scene.primitives.some(p => p.kind === 'rect' && (p.radius || 0) > 0)).toBe(true);
        // 手动选择「标准连通块」时不再自动改名，强制输出 4-连通块路径
        const forced = vectorizeImage(info, { engine: 'qr', qrStyle: 'square', logoMode: 'none', qrRedrawFinders: true });
        expect(forced.detail).toContain('标准方块');
        expect(forced.scene.primitives.some(p => p.kind === 'rect')).toBe(false);
    });

    it('分离保护区半径：太阳码默认 21%、常规码默认 11%，未显式指定时按引擎自动采用', () => {
        const m = qrMatrix('separate-logo-radius', 'M')!;
        const px = rasterizeQrMatrix(m, 12, 30);
        const info = analyzePixels(px.data, px.width, px.height);
        const qrRes = vectorizeImage(info, { engine: 'qr', logoMode: 'blank', qrRedrawFinders: true });
        // 常规码 11% 中心圆半径约 512*0.11 ≈ 56（而非 21% ≈ 107）
        const blankCircle = qrRes.scene.primitives.find(p => p.kind === 'circle' && p.fill === qrRes.scene.bgColor);
        expect(blankCircle).toBeTruthy();
        expect(blankCircle!.kind === 'circle' && blankCircle!.r).toBeLessThan(70);
    });
});

describe('最新版算法对齐：v8 超采样中心 Logo 渐变与圆角矩形识别', () => {
    const makeBadgeRgba = (kind: 'grad-circle' | 'round-rect' | 'vgrad-dots', size = 448): { rgba: Uint8ClampedArray; w: number; h: number } => {
        const rgba = new Uint8ClampedArray(size * size * 4);
        // 白底
        for (let i = 0; i < size * size; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = 255; }
        const cx = size / 2, cy = size / 2, R = size * 0.34;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const dx = x - cx, dy = y - cy;
                let inside = false;
                if (kind === 'round-rect') {
                    const half = R * 0.95, cr = R * 0.28;
                    const qx = Math.abs(dx) - (half - cr), qy = Math.abs(dy) - (half - cr);
                    inside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) <= cr;
                } else inside = Math.hypot(dx, dy) <= R;
                if (!inside) continue;
                const i = (y * size + x) * 4;
                const t = (y - (cy - R)) / (2 * R); // 0 顶 → 1 底
                if (kind === 'grad-circle' || kind === 'vgrad-dots') {
                    rgba[i] = Math.round(255 * (1 - t) + 30 * t);
                    rgba[i + 1] = Math.round(180 * (1 - t) + 90 * t);
                    rgba[i + 2] = Math.round(60 * (1 - t) + 220 * t);
                } else {
                    rgba[i] = 240; rgba[i + 1] = 120; rgba[i + 2] = 40;
                }
                // 白色图标（双气泡/圆点）
                if (kind === 'vgrad-dots') {
                    if (Math.hypot(dx + R * 0.28, dy) < R * 0.16 || Math.hypot(dx - R * 0.28, dy) < R * 0.16) {
                        rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255;
                    }
                } else if (Math.hypot(dx, dy) < R * 0.28) {
                    rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255;
                }
            }
        }
        return { rgba, w: size, h: size };
    };

    it('识别垂直线性渐变圆底（输出 QrLinearGradient 色标）+ 白色内图标', () => {
        const { rgba, w, h } = makeBadgeRgba('grad-circle');
        const prims = vectorizeCenterLogoCircle(rgba, w, h, w / 2, h / 2, h * 0.34, 1, 0, 0);
        expect(prims).not.toBeNull();
        const bg = prims!.find(p => p.kind === 'circle' && typeof p.fill === 'object');
        expect(bg).toBeTruthy();
        if (bg && bg.kind === 'circle' && typeof bg.fill === 'object') {
            expect(bg.stops).toBeUndefined();
            expect(bg.fill.stops).toHaveLength(2);
            expect(bg.fill.y2).toBe(1); // 垂直渐变
        }
        expect(prims!.some(p => p.kind === 'circle' && p.fill === '#ffffff') || prims!.some(p => p.kind === 'path' && p.fill === '#ffffff')).toBe(true);
    });

    it('按缺角面积估算圆角半径，把圆角矩形徽章映射为带 radius 的 rect', () => {
        const { rgba, w, h } = makeBadgeRgba('round-rect');
        const prims = vectorizeCenterLogoCircle(rgba, w, h, w / 2, h / 2, h * 0.34, 1, 0, 0);
        expect(prims).not.toBeNull();
        const rect = prims!.find(p => p.kind === 'rect');
        expect(rect).toBeTruthy();
        if (rect && rect.kind === 'rect') expect(rect.radius).toBeGreaterThan(8);
    });

    it('渐变背景下用插值底色提取多个白色圆点图标', () => {
        const { rgba, w, h } = makeBadgeRgba('vgrad-dots');
        const prims = vectorizeCenterLogoCircle(rgba, w, h, w / 2, h / 2, h * 0.34, 1, 0, 0);
        expect(prims).not.toBeNull();
        const dots = prims!.filter(p => p.kind === 'circle' && p.fill === '#ffffff');
        expect(dots.length).toBeGreaterThanOrEqual(2);
    });
});

describe('最新版算法对齐：nonzero 绕向回字与透明徽章 S 镂空路径', () => {
    const signedAreaXY = (ring: readonly QrPathNode[]): number => {
        let a = 0;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
        return a / 2;
    };
    it('标准方块定位框输出外顺内逆 fill-rule="nonzero" 复合 path 且无描边', () => {
        const res = buildQrScene({ text: 'nonzero finder', style: 'blocks', redrawFinders: true, color: '#101820' })!;
        const nonzero = res.scene.primitives.filter(p => p.kind === 'path' && p.fillRule === 'nonzero');
        expect(nonzero).toHaveLength(3);
        for (const p of nonzero) {
            if (p.kind === 'path') {
                expect(p.rings).toHaveLength(2);
                // 外环正面积（顺）、内环负面积（逆）
                expect(signedAreaXY(p.rings[0])).toBeGreaterThan(0);
                expect(signedAreaXY(p.rings[1])).toBeLessThan(0);
            }
        }
        const svg = qrSceneToSvg(res.scene);
        expect(svg).toContain('fill-rule="nonzero"');
        expect(svg).not.toContain('stroke=');
    });

    it('透明模式徽章 S 镂空为 evenodd 复合 path（含内部 S 孔洞），导出无白色实线伪装', () => {
        const badge = makeBadgePixels(60);
        const sNodes = buildWeChatSNodes(badge.cx, badge.cy, badge.r * 0.25, badge.r * 0.14, 0, 225, false);
        const hole = knockoutCircleWithStroke(badge.cx, badge.cy, badge.r, sNodes, badge.r * 0.1, '#1c2230');
        expect(hole).not.toBeNull();
        expect(hole!.kind).toBe('path');
        if (hole!.kind === 'path') {
            expect(hole!.rings.length).toBeGreaterThanOrEqual(2); // 外圆 + 至少一条 S 孔洞
        }
        const svg = qrSceneToSvg({ width: badge.W, height: badge.H, color: '#1c2230', transparent: true, bgColor: '#ffffff', bgRadius: 0, bgEnabled: false, primitives: [hole!] });
        expect(svg).toContain('fill-rule="evenodd"');
        expect(svg).not.toContain('stroke=');
        expect(svg).not.toContain('<rect'); // 透明无底板
    });
});
