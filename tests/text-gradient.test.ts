import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('文字渐变填充', () => {
    it('填充面板对文字开放，渐变色标逻辑纳入文字', () => {
        const panel = read('../src/panel.ts');
        expect(panel).toContain("$<HTMLSelectElement>('elBgType').disabled = !cap.canFill;");
        const styles = read('../src/styles.ts');
        expect(styles).toMatch(/function isFillableShape[\s\S]{0,220}el\.type === 'text' \|\| elCanFill\(el\)/);
        expect(styles).toContain('// 文字的 fill 即字形填充，同样支持纯色 / 渐变');
    });

    it('编辑器用 background-clip:text 把渐变裁剪到字形', () => {
        const render = read('../src/render.ts');
        expect(render).toContain("container.style.background = fillToCSS(el.fill);");
        expect(render).toContain("container.style.webkitBackgroundClip = 'text';");
        expect(render).toContain("container.style.webkitTextFillColor = 'transparent';");
    });

    it('PNG 导出文字保留填充渐变并通过离屏透明度蒙版合成', () => {
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('const hasFillGradient = paint === \'fill\' && !color');
        expect(exporter).toContain('canvasGradient(ctx, f.mode, f.angle, f.posX, f.posY, fillStops(f)');
        expect(exporter).toContain('ctx.fillStyle = textPaintStyle(ctx, el, runColor, mode);');
        expect(exporter).toContain('transparencyMaskStops(t, \'#ffffff\')');
        expect(exporter).toContain("oc.globalCompositeOperation = 'destination-in'");
    });

    it('SVG 导出文字填充使用渐变定义', () => {
        const vector = read('../src/vector-export.ts');
        expect(vector).toContain("const tf = fillDefs('tf' + i, el.fill);");
        expect(vector).toContain('if (tf.def) defs.push(tf.def);');
        expect(vector).toContain('const fill = ` fill="${tf.ref}"`;');
    });

    it('再应用纯色时回到实色填充', () => {
        expect(read('../src/styles.ts')).toContain("e.fill.mode = 'solid';");
        expect(read('../src/swatches.ts')).toContain("if (e.type === 'text') e.fill.mode = 'solid';");
        expect(read('../src/bucket.ts')).toContain('el.fill.mode = \'solid\';');
    });
});
