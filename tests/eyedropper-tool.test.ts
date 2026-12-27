import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { insideCanvasWorld, loupeSourceRect, parseCssColorRgb, rgbaToHex, samplePixelHex, samplePixelHexOver, worldToSamplePixel } from '../src/color-sample';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('吸管取色像素工具', () => {
    it('RGB 转 #RRGGBB：四舍五入并补零', () => {
        expect(rgbaToHex(0, 0, 0)).toBe('#000000');
        expect(rgbaToHex(255, 255, 255)).toBe('#FFFFFF');
        expect(rgbaToHex(79.6, 107, 255)).toBe('#506BFF');
        expect(rgbaToHex(-4, 300, 12)).toBe('#00FF0C');
    });

    it('从像素数据取色：正常取色、透明与越界返回 null', () => {
        const data = new Uint8ClampedArray([10, 20, 30, 255, 200, 150, 100, 255]);
        expect(samplePixelHex(data, 2, 0, 0)).toBe('#0A141E');
        expect(samplePixelHex(data, 2, 1, 0)).toBe('#C89664');
        expect(samplePixelHex(data, 2, 2, 0)).toBeNull();
        const transparent = new Uint8ClampedArray([10, 20, 30, 0]);
        expect(samplePixelHex(transparent, 1, 0, 0)).toBeNull();
    });

    it('世界坐标按离屏倍率换算像素，画布外返回 null', () => {
        expect(worldToSamplePixel({ x: 100, y: 50 }, 1, 400, 300)).toEqual({ x: 100, y: 50 });
        expect(worldToSamplePixel({ x: 100, y: 50 }, 0.5, 400, 300)).toEqual({ x: 50, y: 25 });
        expect(worldToSamplePixel({ x: 10, y: 10 }, 1, 5, 5)).toBeNull();
        expect(worldToSamplePixel({ x: -1, y: 10 }, 1, 400, 300)).toBeNull();
    });

    it('画布范围判定包含边界', () => {
        expect(insideCanvasWorld({ x: 0, y: 0 }, 800, 600)).toBe(true);
        expect(insideCanvasWorld({ x: 800, y: 600 }, 800, 600)).toBe(true);
        expect(insideCanvasWorld({ x: 801, y: 300 }, 800, 600)).toBe(false);
        expect(insideCanvasWorld({ x: 200, y: -1 }, 800, 600)).toBe(false);
    });

    it('放大镜取样区域以指针为中心，按相对屏幕的倍率换算', () => {
        // 屏幕 8 倍放大、124px 镜面 → 覆盖约 15.5 世界像素；缩放 1、取样倍率 1
        const at1 = loupeSourceRect({ x: 100, y: 50 }, 1, 1, 124, 8);
        expect(at1.size).toBeCloseTo(15.5);
        expect(at1.x).toBeCloseTo(100 - 7.75);
        expect(at1.y).toBeCloseTo(50 - 7.75);
        // 画布放大到 2 倍时，镜面覆盖的世界像素减半
        const at2 = loupeSourceRect({ x: 100, y: 50 }, 1, 2, 124, 8);
        expect(at2.size).toBeCloseTo(7.75);
        // 取样画布降采样时，同步缩小取样像素数
        const atHalf = loupeSourceRect({ x: 100, y: 50 }, 0.5, 1, 124, 8);
        expect(atHalf.size).toBeCloseTo(7.75);
        expect(atHalf.x).toBeCloseTo(50 - 3.875);
    });

    it('解析舞台底色：十六进制与 rgb()/rgba()', () => {
        expect(parseCssColorRgb('#e9ecf4')).toEqual([233, 236, 244]);
        expect(parseCssColorRgb('#fff')).toEqual([255, 255, 255]);
        expect(parseCssColorRgb('rgb(233, 236, 244)')).toEqual([233, 236, 244]);
        // 半透明与白色合成
        expect(parseCssColorRgb('rgba(0, 0, 0, 0.5)')).toEqual([127.5, 127.5, 127.5]);
        expect(parseCssColorRgb('rgba(0, 0, 0, 0)')).toBeNull();
        expect(parseCssColorRgb('transparent')).toBeNull();
    });

    it('画板外透明像素按舞台底色合成，半透明按 alpha 混合', () => {
        const stage: [number, number, number] = [233, 236, 244];
        const transparent = new Uint8ClampedArray([0, 0, 0, 0]);
        expect(samplePixelHexOver(transparent, 1, 0, 0, stage)).toBe('#E9ECF4');
        const opaque = new Uint8ClampedArray([255, 0, 0, 255]);
        expect(samplePixelHexOver(opaque, 1, 0, 0, stage)).toBe('#FF0000');
        const half = new Uint8ClampedArray([255, 0, 0, 128]);
        const mixed = samplePixelHexOver(half, 1, 0, 0, stage);
        expect(mixed).not.toBeNull();
        expect(mixed).toMatch(/^#[0-9A-F]{6}$/);
        expect(samplePixelHexOver(opaque, 1, 5, 0, stage)).toBeNull();
    });
});

describe('吸管工具：取色期间保留画布缩放', () => {
    it('吸管是独立工具且按钮进入应用内取色模式', () => {
        expect(read('../src/types.ts')).toContain("'eyedropper'");
        const html = read('../index.html');
        expect(html).toContain('id="railEyedropper" data-act="setTool" data-arg="eyedropper"');
        expect(html).toContain('id="eyedropperHover"');
    });

    it('切换工具时挂载光标类并预热 / 释放取样画布', () => {
        const tools = read('../src/tools.ts');
        expect(tools).toContain("classList.toggle('tool-eyedropper', name === 'eyedropper')");
        expect(tools).toContain("'railEyedropper'");
        expect(tools).toContain('warmEyedropper()');
        expect(tools).toContain('releaseEyedropper()');
        expect(tools).toContain('滚轮缩放');
    });

    it('取色不走原生 EyeDropper：点击取色、悬停预览，滚轮缩放保持可用', () => {
        const src = read('../src/eyedropper.ts');
        expect(src).toContain("await import('./exporter')");
        expect(src).toContain('renderModelToCanvas');
        expect(src).toContain('export async function pickEyedropperAt');
        expect(src).toContain('export function updateEyedropperHover');
        const interaction = read('../src/interaction.ts');
        expect(interaction).toContain('void pickEyedropperAt(e)');
        expect(interaction).toContain('updateEyedropperHover(e)');
        expect(interaction).toContain("if (state.tool === 'eyedropper') refreshEyedropperHover();");
    });

    it('悬停显示圆形放大镜（放大像素 + 十字准心 + 中心取样圈）', () => {
        const src = read('../src/eyedropper.ts');
        expect(src).toContain('LOUPE_MAGNIFY');
        expect(src).toContain('function drawLoupe(');
        expect(src).toContain('imageSmoothingEnabled = false');
        expect(src).toContain('loupeSourceRect(');
        expect(src).toContain('placeLoupe(');
        expect(read('../index.html')).toContain('id="eyedropperLoupe"');
        expect(read('../index.html')).toContain('id="eyedropperLoupeCanvas"');
        const css = read('../style.css');
        expect(css).toContain('.eyedropper-loupe.on');
        expect(css).toContain('image-rendering: pixelated');
    });

    it('解除画板范围限制：取样覆盖可见工作区，画板外按舞台底色合成', () => {
        const src = read('../src/eyedropper.ts');
        expect(src).toContain('function visibleWorldBounds(');
        expect(src).toContain('backgroundRect: { x: 0, y: 0, w: cw, h: ch }');
        expect(src).toContain('samplePixelHexOver');
        expect(src).toContain('function stageRgb(');
        expect(src).not.toContain('请在画布范围内取色');
        expect(src).not.toContain('insideCanvasWorld(world');
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('backgroundRect?: { x: number; y: number; w: number; h: number }');
        expect(exporter).toContain('else if (o.backgroundRect)');
    });

    it('吸管模式可用 I 进入、Esc 退出', () => {
        const shortcuts = read('../src/shortcuts.ts');
        expect(shortcuts).toContain("setTool('eyedropper')");
        expect(shortcuts).toContain("if (state.tool === 'eyedropper') setTool('select')");
    });

    it('吸管取色后进入颜料桶上色流程，右键或 Esc 可直接结束返回选择工具', () => {
        const eyedropper = read('../src/eyedropper.ts');
        const interaction = read('../src/interaction.ts');
        const tools = read('../src/tools.ts');
        const shortcuts = read('../src/shortcuts.ts');
        expect(eyedropper).toMatch(/state\.bucketFromEyedropper = true;\s*setTool\('bucket'\);/);
        expect(tools).toContain("if (name !== 'bucket') state.bucketFromEyedropper = false;");
        expect(interaction).toMatch(/function confirmCurrentCommand\(\)[\s\S]{0,260}state\.tool === 'bucket' && state\.bucketFromEyedropper[\s\S]{0,160}setTool\('select'\)/);
        expect(shortcuts).toContain("else if (state.tool === 'bucket' && state.bucketFromEyedropper) setTool('select');");
    });

    it('吸管光标与取色预览样式存在', () => {
        const css = read('../style.css');
        expect(css).toContain('.viewport.tool-eyedropper');
        expect(css).toContain('.eyedropper-hover-chip');
        expect(css).toContain('.eyedropper-loupe-ring');
        expect(css).toContain('.eyedropper-loupe.on { display: flex; }');
    });
});
