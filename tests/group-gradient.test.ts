import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('组合整体渐变', () => {
    it('按组合边界生成成员本地色标，并保留组级色标', () => {
        const styles = read('../src/styles.ts');
        const model = read('../src/model.ts');
        const types = read('../src/types.ts');
        const panel = read('../src/panel.ts');
        expect(styles).toContain('function fillUnits(');
        expect(styles).toContain('function localGradientStops(');
        expect(styles).toContain('function applyUnitGradient(');
        expect(styles).toContain('el.fill.groupStops = cloneStops(global)');
        expect(styles).toContain('delete e.fill.groupStops');
        expect(model).toContain('const groupStops = normalizeStops(o.groupStops)');
        expect(types).toContain('groupStops?: GradientStop[]');
        expect(panel).toContain('f.groupStops && f.groupStops.length >= 2');
    });
});
