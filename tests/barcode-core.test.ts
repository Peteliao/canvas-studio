import { describe, expect, it } from 'vitest';
import { buildBarcodeScene, encodeCode128, type BarcodeFormat } from '../src/barcode-core';
import { qrSceneToSvg, withXmlDeclaration } from '../src/qr-core';

describe('Phase 3A：1D Barcode 编码标准向量与 BWR', () => {
    it('EAN-13 / EAN-8 / UPC-A 标准测试向量与 Mod-10 校验位', () => {
        const ean13 = buildBarcodeScene({ format: 'EAN-13', value: '590123412345', showText: false });
        expect(ean13.checkDigit).toBe('7');
        expect(ean13.bits.length).toBe(95 + 20);
        expect(ean13.bits.slice(10, 13)).toBe('101');
        expect(ean13.bits.slice(55, 60)).toBe('01010');
        expect(ean13.bits.slice(-13, -10)).toBe('101');
        expect(() => buildBarcodeScene({ format: 'EAN-13', value: '5901234123458' })).toThrow(/校验位/);

        const ean8 = buildBarcodeScene({ format: 'EAN-8', value: '9638507', showText: false });
        expect(ean8.checkDigit).toBe('4');
        expect(ean8.bits.length).toBe(67 + 20);
        expect(ean8.bits.slice(10, 13)).toBe('101');

        const upca = buildBarcodeScene({ format: 'UPC-A', value: '03600029145', showText: false });
        expect(upca.checkDigit).toBe('2');
        expect(upca.bits.length).toBe(95 + 20);
    });

    it('Code 128 Auto A/B/C：双数字压缩与 Mod-103 校验', () => {
        const c = encodeCode128('12345678');
        expect(c.bits.startsWith('11010011100')).toBe(true); // Start C (105)
        expect(c.bits.endsWith('1100011101011')).toBe(true); // Stop (106)
        expect(c.bits.length).toBe(11 + 11 * 4 + 11 + 13);
        const alpha = buildBarcodeScene({ format: 'CODE-128', value: 'Hello-128', showText: true });
        expect(alpha.scene.primitives.some(p => p.kind === 'text')).toBe(true);
        expect(alpha.bits.slice(10, -10).endsWith('1100011101011')).toBe(true);
    });

    it('Code 39 / ITF-14 / Codabar 标准长度与可选校验', () => {
        const c39 = buildBarcodeScene({ format: 'CODE-39', value: 'ABC-123', checkDigit: 'mod43', showText: false });
        expect(c39.checkDigit).toBeDefined();
        expect(c39.bits.length % 12).toBe(0); // 9 元素 + 1 窄空，宽 3X → 每字符 12 模块
        const itf = buildBarcodeScene({ format: 'ITF-14', value: '0001234567890', frame: true, showText: false });
        expect(itf.checkDigit).toBe('5');
        expect(itf.scene.primitives.filter(p => p.kind === 'rect').length).toBeGreaterThan(itf.barsCount);
        const codabar = buildBarcodeScene({ format: 'CODABAR', value: '123456789', showText: false });
        expect(codabar.bits.length).toBeGreaterThan(50);
    });

    it('BWR > 0 时黑条严格按 w - bwr 居中内缩且中心点不变', () => {
        const a = buildBarcodeScene({ format: 'EAN-13', value: '590123412345', bwr: 0, showText: false });
        const b = buildBarcodeScene({ format: 'EAN-13', value: '590123412345', bwr: 0.1, showText: false });
        expect(a.barsCount).toBe(b.barsCount);
        const barsA = a.scene.primitives.filter(p => p.kind === 'rect');
        const barsB = b.scene.primitives.filter(p => p.kind === 'rect');
        for (let i = 0; i < barsA.length; i++) {
            const ra = barsA[i], rb = barsB[i];
            if (ra.kind !== 'rect' || rb.kind !== 'rect') continue;
            expect(rb.w).toBeCloseTo(ra.w - 0.1 * a.X, 5);
            expect(rb.x + rb.w / 2).toBeCloseTo(ra.x + ra.w / 2, 5);
        }
    });

    it('条码场景导出纯净 SVG（XML 声明、text 图元、无描边伪装）', () => {
        const res = buildBarcodeScene({ format: 'EAN-13', value: '590123412345', showText: true });
        const svg = withXmlDeclaration(qrSceneToSvg(res.scene));
        expect(svg.startsWith('<?xml')).toBe(true);
        expect(svg).toContain('<text ');
        expect(svg).not.toContain('stroke=');
        expect((svg.match(/<defs>/g) || []).length).toBeLessThanOrEqual(1);
    });
});
