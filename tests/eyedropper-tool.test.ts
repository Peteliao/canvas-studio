import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { insideCanvasWorld, rgbaToHex, samplePixelHex, worldToSamplePixel } from '../src/color-sample';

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
        expect(interaction).toContain("if (state.tool === 'eyedropper') hideEyedropperHover();");
    });

    it('吸管模式可用 I 进入、Esc 退出', () => {
        const shortcuts = read('../src/shortcuts.ts');
        expect(shortcuts).toContain("setTool('eyedropper')");
        expect(shortcuts).toContain("else if (state.tool === 'eyedropper') setTool('select')");
    });

    it('吸管光标与取色预览样式存在', () => {
        const css = read('../style.css');
        expect(css).toContain('.viewport.tool-eyedropper');
        expect(css).toContain('.eyedropper-hover.on');
        expect(css).toContain('.eyedropper-hover-chip');
    });
});
