import { describe, expect, it } from 'vitest';
import { assetExtension, decodeDataURL, encodeDataURL, hashBytes, hashDataURL } from '../src/asset-core';

describe('资源二进制与内容哈希', () => {
    it('data URL 与二进制可无损往返', () => {
        const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 65]);
        const url = encodeDataURL(bytes, 'image/png');
        const decoded = decodeDataURL(url);
        expect(decoded.mime).toBe('image/png');
        expect(Array.from(decoded.bytes)).toEqual(Array.from(bytes));
    });

    it('相同内容得到相同哈希，不同内容得到不同哈希', async () => {
        const a = encodeDataURL(new Uint8Array([1, 2, 3]), 'image/png');
        const b = encodeDataURL(new Uint8Array([1, 2, 3]), 'image/jpeg');
        const c = encodeDataURL(new Uint8Array([3, 2, 1]), 'image/png');
        expect(await hashDataURL(a)).toBe(await hashDataURL(b));
        expect(await hashDataURL(a)).not.toBe(await hashDataURL(c));
        expect(await hashBytes(new Uint8Array())).toMatch(/^[a-f0-9]{16,64}$/);
    });

    it('百分号编码的 SVG data URL（非 base64）可直接解析', () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#ffffff"/></svg>';
        const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        const decoded = decodeDataURL(url);
        expect(decoded.mime).toBe('image/svg+xml');
        expect(new TextDecoder().decode(decoded.bytes)).toBe(svg);
        expect(decoded.base64.length).toBeGreaterThan(0);
    });

    it('按 MIME 推导项目包中的资源扩展名', () => {
        expect(assetExtension(encodeDataURL(new Uint8Array([1]), 'image/webp'))).toBe('webp');
        expect(assetExtension(encodeDataURL(new Uint8Array([1]), 'image/svg+xml'))).toBe('svg');
        expect(assetExtension('application/octet-stream')).toBe('bin');
    });
});
