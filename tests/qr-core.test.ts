import { describe, expect, it } from 'vitest';
import { QR_MAX_TEXT, qrMatrix, qrPathData, qrSvgDataURL, qrSvgMarkup } from '../src/qr-core';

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
