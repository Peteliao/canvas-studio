import { describe, expect, it } from 'vitest';
import '../src/state';
import { crc32, readZip, readZipAsync } from '../src/zip';
import { buildProjectPackage, parseProjectBytesAsync, readProjectPackageAsync } from '../src/project-package';
import { VERSION } from '../src/constants';
import { makeFill } from '../src/model';
import type { Model } from '../src/types';

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
    const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

interface BuildOpts {
    method?: 0 | 8;
    declaredUncompSize?: number;
    corruptCrc?: boolean;
    dataDescriptor?: boolean;
    zip64Count?: boolean;
}

/** 构造 ZIP 包（默认 method=8 deflate），支持构造畸形头以验证安全上限 */
async function buildDeflateZip(files: Array<{ name: string; data: Uint8Array }>, opts: BuildOpts = {}): Promise<Uint8Array> {
    const method = opts.method ?? 8;
    const chunks: Uint8Array[] = [];
    const central: Uint8Array[] = [];
    let offset = 0;
    const enc = new TextEncoder();
    for (const f of files) {
        const name = enc.encode(f.name);
        const comp = method === 8 ? await deflateRaw(f.data) : f.data;
        const crc = opts.corruptCrc ? ((crc32(f.data) ^ 0xff) >>> 0) : crc32(f.data);
        const uncompDeclared = opts.declaredUncompSize ?? f.data.length;
        const localFlags = 0x0800 | (opts.dataDescriptor ? 8 : 0);
        const header = new Uint8Array(30 + name.length);
        const lv = new DataView(header.buffer);
        lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, localFlags, true);
        lv.setUint16(8, method, true); lv.setUint32(14, opts.dataDescriptor ? 0 : crc, true);
        lv.setUint32(18, opts.dataDescriptor ? 0 : comp.length, true);
        lv.setUint32(22, opts.dataDescriptor ? 0 : uncompDeclared, true);
        lv.setUint16(26, name.length, true);
        header.set(name, 30);
        const tail = opts.dataDescriptor ? new Uint8Array(16) : new Uint8Array(0);
        if (opts.dataDescriptor) {
            const tv = new DataView(tail.buffer);
            tv.setUint32(0, 0x08074b50, true); tv.setUint32(4, crc, true);
            tv.setUint32(8, comp.length, true); tv.setUint32(12, f.data.length, true);
        }
        const local = new Uint8Array(header.length + comp.length + tail.length);
        local.set(header, 0); local.set(comp, header.length); local.set(tail, header.length + comp.length);
        chunks.push(local);

        const c = new Uint8Array(46 + name.length);
        const cv = new DataView(c.buffer);
        cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
        cv.setUint16(8, localFlags, true); cv.setUint16(10, method, true); cv.setUint32(16, crc, true);
        cv.setUint32(20, comp.length, true); cv.setUint32(24, uncompDeclared, true);
        cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true);
        c.set(name, 46); central.push(c);
        offset += local.length;
    }
    const centralSize = central.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    const count = opts.zip64Count ? 0xffff : files.length;
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, count, true); ev.setUint16(10, count, true);
    ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
    const total = offset + centralSize + 22;
    const out = new Uint8Array(total);
    let p = 0;
    for (const arr of [...chunks, ...central, eocd]) { out.set(arr, p); p += arr.length; }
    return out;
}

describe('ZIP deflate 解压兼容（待确认 #8）', () => {
    it('方法为 8（deflate）的项目包可完整读回多页与资源', async () => {
        const model: Model = {
            version: VERSION, name: 'deflate 测试',
            canvas: { w: 800, h: 600, background: makeFill({}), lockedRatio: false },
            elements: [], guides: []
        };
        const storeZip = buildProjectPackage(model, {}, 'deflate 测试');
        const manifestData = readZip(storeZip).get('project.json')!;
        const zip = await buildDeflateZip([{ name: 'project.json', data: manifestData }]);
        const pkg = await readProjectPackageAsync(zip);
        expect(pkg.model.name).toBe('deflate 测试');
        const imported = await parseProjectBytesAsync(zip, () => 'img_new');
        expect(imported.name).toBe('deflate 测试');
    });

    it('伪造较小声明解压大小的小容量 ZIP 炸弹会在流式读取时立即中止', async () => {
        const bombPayload = new Uint8Array(16 * 1024 * 1024).fill(0x41);
        const zip = await buildDeflateZip([{ name: 'big.bin', data: bombPayload }], { declaredUncompSize: 64 });
        await expect(readZipAsync(zip)).rejects.toThrow(/超出/);
    });

    it('deflate 数据 CRC 损坏时拒绝读取', async () => {
        const zip = await buildDeflateZip([{ name: 'a.txt', data: new TextEncoder().encode('hello world') }], { corruptCrc: true });
        await expect(readZipAsync(zip)).rejects.toThrow(/CRC|校验/);
    });

    it('带 data descriptor（flags & 8）的 store 条目可正常读取', async () => {
        const zip = await buildDeflateZip([{ name: 'a.txt', data: new TextEncoder().encode('descriptor ok') }], { method: 0, dataDescriptor: true });
        const files = readZip(zip);
        expect(new TextDecoder().decode(files.get('a.txt'))).toBe('descriptor ok');
    });

    it('ZIP64 哨兵值给出明确错误提示', async () => {
        const zip = await buildDeflateZip([{ name: 'a.txt', data: new Uint8Array([1]) }], { zip64Count: true });
        expect(() => readZip(zip)).toThrow(/ZIP64/);
    });
});
