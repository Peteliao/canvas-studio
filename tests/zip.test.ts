import { describe, expect, it } from 'vitest';
import { crc32, createZip, isZipBytes, readZip } from '../src/zip';

describe('轻量 ZIP 项目包容器', () => {
    it('可写入并读回二进制文件与 UTF-8 文件名', () => {
        const payload = new Uint8Array([0, 10, 255, 66, 128]);
        const zip = createZip([
            { name: 'project.json', data: new TextEncoder().encode('{"format":"canvas-studio-project"}') },
            { name: 'assets/资源_1.png', data: payload }
        ]);
        expect(isZipBytes(zip)).toBe(true);
        const files = readZip(zip);
        expect(files.size).toBe(2);
        expect(Array.from(files.get('assets/资源_1.png') || [])).toEqual(Array.from(payload));
        expect(new TextDecoder().decode(files.get('project.json'))).toContain('canvas-studio-project');
    });

    it('CRC32 对已知输入给出标准值', () => {
        expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    });

    it('拒绝非 ZIP 数据与缺失目录', () => {
        expect(isZipBytes(new Uint8Array([1, 2, 3, 4]))).toBe(false);
        expect(() => readZip(new Uint8Array(64))).toThrow();
    });
});
