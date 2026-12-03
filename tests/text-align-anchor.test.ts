import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('文本自动紧贴的对齐锚点', () => {
    it('自动宽度变化时居中/右对齐按对侧锚定 x', () => {
        const render = read('../src/render.ts');
        expect(render).toMatch(/t\.align === 'center' \|\| t\.align === 'right'[\s\S]{0,200}el\.x = round2/);
    });

    it('撤销/重做恢复内部快照不转换固定文本框', () => {
        const history = read('../src/history.ts');
        expect(history).toMatch(/export function applySnapshot\(json: string, tightenText = true\)/);
        expect(history).toMatch(/repairLoadedTextFit\(tightenText\)/);
        const internal = /applySnapshot\(undoStack\[historyIndex\], false\)/g;
        expect((history.match(internal) || []).length).toBe(2);
    });

    it('外部载入仍对老数据执行紧贴修复', () => {
        const history = read('../src/history.ts');
        expect(history).toMatch(/loadAuto[\s\S]{0,900}repairLoadedTextFit\(true\)/);
    });
});
