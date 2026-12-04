import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

// outline / border 宽度会被浏览器钳到至少 1 局部像素，高倍缩放下会变粗；
// 因此描边改用 box-shadow 环（扩散半径不被钳制），带边框的手柄改用 transform: scale(1/zoom)
describe('选中框与手柄随缩放保持屏幕恒定大小', () => {
    const css = read('../style.css');
    const render = read('../src/render.ts');

    it('缩放时同步写入 --ui-scale = 1/zoom', () => {
        expect(render).toContain("layer.style.setProperty('--ui-scale', String(lockScale));");
        expect(render).toContain('const lockScale = 1 / state.zoom;');
    });

    it('选中描边用 box-shadow 环折算，选框用扩散环而非会被钳制的边框', () => {
        expect(css).toContain('.canvas-element.active { box-shadow: 0 0 0 calc(2px * var(--ui-scale, 1)) var(--primary);');
        expect(css).not.toContain('.canvas-element.active { outline:');
        expect(css).toContain('#selectionBox { position: absolute; border: 0; box-shadow: 0 0 0 calc(1px * var(--ui-scale, 1)) var(--primary);');
        expect(css).not.toContain('#selectionBox { position: absolute; border: calc(');
    });

    it('缩放手柄用 transform 缩放保持屏幕尺寸与边框比例', () => {
        expect(css).toContain('.resizer { width: 9px; height: 9px;');
        expect(css).toContain('border: 1.5px solid var(--primary); position: absolute; display: none; z-index: 10000;');
        expect(css).toContain('.resizer { width: 9px; height: 9px; background: var(--bg-surface); border: 1.5px solid var(--primary); position: absolute; display: none; z-index: 10000; border-radius: 50%; box-shadow: var(--shadow-sm); transform: scale(var(--ui-scale, 1)); transform-origin: center; }');
        expect(css).toContain('.resizer-nw { top: -4.5px; left: -4.5px;');
        expect(css).toContain('.resizer-n { top: -4.5px; left: calc(50% - 4.5px);');
        // 边条是透明命中区，无边框，用分数尺寸即可精确折算
        expect(css).toContain('.resizer-edge-n { top: calc(-4px * var(--ui-scale, 1)); left: 0; right: 0; width: auto; height: calc(8px * var(--ui-scale, 1));');
    });

    it('旋转手柄、连线与旋转中心同步折算', () => {
        expect(css).toContain('.rotator { width: 11px; height: 11px;');
        expect(css).toContain('top: calc(-5.5px - 21.5px * var(--ui-scale, 1)); left: calc(50% - 5.5px);');
        expect(css).toContain('transform: scale(var(--ui-scale, 1)); transform-origin: center; }');
        expect(css).toContain('.rotator-line { width: 1px; height: 16px;');
        expect(css).toContain('top: calc(-8px - 8px * var(--ui-scale, 1)); left: calc(50% - .5px);');
        expect(css).toContain('.pivot-handle { position: absolute; width: 16px; height: 16px; margin: -8px 0 0 -8px;');
    });

    it('曲线节点与控制柄也不例外', () => {
        expect(css).toContain('.curve-node { position: absolute; width: 11px; height: 11px; margin: -5.5px 0 0 -5.5px;');
        expect(css).toContain('.curve-ctrl { position: absolute; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px;');
    });

    it('旋转模式四角标识已在视口层恒定大小，不参与折算', () => {
        const rotatemarks = read('../src/rotatemarks.ts');
        expect(rotatemarks).toContain('标识放在视口层（屏幕坐标、恒定大小）');
        expect(css).toContain('.rotate-marks-layer { position: absolute; inset: 0; z-index: 20002;');
    });
});
