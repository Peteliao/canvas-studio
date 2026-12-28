import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const mocks = vi.hoisted(() => ({
    protectedIds: [] as string[],
    toasts: [] as string[]
}));

vi.mock('../src/utils', async importOriginal => {
    const actual = await importOriginal<typeof import('../src/utils')>();
    return {
        ...actual,
        toast: (msg: string) => { mocks.toasts.push(msg); },
        $: () => null,
        $opt: () => null,
        uid: (prefix: string) => `${prefix}_test`
    };
});
vi.mock('../src/history', () => ({
    historyProtectedAssetIds: () => mocks.protectedIds
}));

/* 轻量内存 IndexedDB：覆盖 put/get/delete/clear/getAll/getAllKeys/openCursor 与事务失败注入 */
class FakeRequest<T = unknown> {
    result: T | undefined;
    error: unknown = null;
    onsuccess?: (() => void) | null;
    onerror?: (() => void) | null;
}
class FakeTransaction {
    oncomplete?: (() => void) | null;
    onerror?: (() => void) | null;
    onabort?: (() => void) | null;
    error: unknown = null;
    pending = 0;
    constructor(private stores: Map<string, Map<IDBValidKey, unknown>>, public failWrites: boolean, public mode: IDBTransactionMode) {}
    private schedule(fn: () => void, req: FakeRequest): FakeRequest {
        this.pending++;
        queueMicrotask(() => {
            try {
                fn();
                const withResult = req as FakeRequest & { resultFn?: () => unknown };
                if (withResult.resultFn) withResult.result = withResult.resultFn();
                req.onsuccess?.();
            } catch (e) {
                req.error = e;
                this.error = e;
                req.onerror?.();
                this.onerror?.();
                this.onabort?.();
                return;
            }
            this.pending--;
            if (this.pending === 0) queueMicrotask(() => this.oncomplete?.());
        });
        return req;
    }
    objectStore(name: string) {
        const map = this.stores.get(name);
        if (!map) throw new Error('missing store: ' + name);
        const fail = () => {
            if (this.mode === 'readwrite' && this.failWrites) {
                const err = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
                throw err;
            }
        };
        const keyPathOf = (): string | null => (name === 'projects' || name === 'versions' || name === 'autosave' ? 'id' : name === 'fonts' ? 'family' : null);
        return {
            put: (value: unknown, key?: IDBValidKey) => {
                const kp = keyPathOf();
                const resolved = kp ? (value as Record<string, unknown>)[kp] as IDBValidKey : key!;
                return this.schedule(() => { fail(); map.set(resolved, value); }, new FakeRequest());
            },
            get: (key: IDBValidKey) => this.schedule(() => { /* read */ }, Object.assign(new FakeRequest(), {
                resultFn: () => map.get(key) ?? null
            })) as FakeRequest & { resultFn: () => unknown },
            delete: (key: IDBValidKey) => this.schedule(() => { fail(); map.delete(key); }, new FakeRequest()),
            clear: () => this.schedule(() => { fail(); map.clear(); }, new FakeRequest()),
            getAll: () => this.schedule(() => { /* read */ }, Object.assign(new FakeRequest(), {
                resultFn: () => Array.from(map.values())
            })) as FakeRequest & { resultFn: () => unknown },
            getAllKeys: () => this.schedule(() => { /* read */ }, Object.assign(new FakeRequest(), {
                resultFn: () => Array.from(map.keys())
            })) as FakeRequest & { resultFn: () => unknown },
            count: (key?: IDBValidKey) => this.schedule(() => { /* read */ }, Object.assign(new FakeRequest(), {
                resultFn: () => (key === undefined ? map.size : (map.has(key) ? 1 : 0))
            })) as FakeRequest & { resultFn: () => unknown },
            openCursor: () => {
                const entries = Array.from(map.entries());
                let idx = 0;
                let req!: FakeRequest & { result: unknown };
                const emit = (): void => {
                    if (idx >= entries.length) req.result = null;
                    else {
                        const [key, value] = entries[idx++];
                        req.result = { key, value, continue: () => this.schedule(emit, req) };
                    }
                    req.onsuccess?.();
                };
                req = this.schedule(emit, new FakeRequest()) as FakeRequest & { result: unknown };
                return req;
            }
        };
    }
}
class FakeDB {
    stores = new Map<string, Map<IDBValidKey, unknown>>();
    objectStoreNames = { contains: (name: string) => this.stores.has(name) };
    constructor(public failWrites = false) {
        for (const name of ['assets', 'blobs', 'assetAliases', 'projects', 'versions', 'fonts', 'autosave']) {
            this.stores.set(name, new Map());
        }
    }
    transaction(_name: string | string[], mode: IDBTransactionMode = 'readonly') {
        return new FakeTransaction(this.stores, this.failWrites, mode);
    }
    close(): void { /* ignore */ }
}
class FakeFactory {
    constructor(public db: FakeDB) {}
    open(): FakeOpenRequest {
        const req = new FakeOpenRequest(this.db);
        queueMicrotask(() => { req.result = this.db; req.onupgradeneeded?.(); req.onsuccess?.(); });
        return req;
    }
}
class FakeOpenRequest extends FakeRequest<FakeDB> {
    onupgradeneeded?: (() => void) | null;
    onblocked?: (() => void) | null;
}
class FakeLocalStorage {
    map = new Map<string, string>();
    failWrites = false;
    get length() { return this.map.size; }
    key(i: number) { return Array.from(this.map.keys())[i] || null; }
    getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
    setItem(k: string, v: string) {
        if (this.failWrites) throw Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
        this.map.set(k, String(v));
    }
    removeItem(k: string) { this.map.delete(k); }
}
class FakeFileReader {
    result: string | null = null;
    onload?: (() => void) | null;
    onerror?: (() => void) | null;
    readAsDataURL(blob: Blob): void {
        void blob.arrayBuffer().then(buf => {
            this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`;
            this.onload?.();
        }).catch(() => this.onerror?.());
    }
}

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG2_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

let fakeDb: FakeDB;
let fakeStorage: FakeLocalStorage;

async function projectJSON(assetIds: { assetId?: string; originalAssetId?: string; maskAssetId?: string } = {}): Promise<string> {
    await import('../src/state');
    const { VERSION } = await import('../src/constants');
    const { buildElement, makeFill } = await import('../src/model');
    const el = buildElement('image', 0, 0);
    el.image = { assetId: assetIds.assetId || null, originalAssetId: assetIds.originalAssetId || null, crop: null };
    el.maskAssetId = assetIds.maskAssetId || null;
    return JSON.stringify({
        version: VERSION, name: '测试项目',
        canvas: { w: 800, h: 600, background: makeFill({ mode: 'solid', color: '#ffffff' }), lockedRatio: false },
        elements: [el], guides: [], components: []
    });
}

async function seedAsset(db: ReturnType<typeof import('../src/db')>, id: string, dataURL: string): Promise<string> {
    const { decodeDataURL, hashBytes } = await import('../src/asset-core');
    return hashBytes(decodeDataURL(dataURL).bytes);
}

beforeEach(() => {
    vi.resetModules();
    mocks.protectedIds = [];
    mocks.toasts = [];
    fakeDb = new FakeDB();
    fakeStorage = new FakeLocalStorage();
    (globalThis as unknown as Record<string, unknown>).window = { indexedDB: new FakeFactory(fakeDb), setTimeout: setTimeout };
    (globalThis as unknown as Record<string, unknown>).indexedDB = new FakeFactory(fakeDb);
    (globalThis as unknown as Record<string, unknown>).localStorage = fakeStorage;
    (globalThis as unknown as Record<string, unknown>).FileReader = FakeFileReader;
    (globalThis as unknown as Record<string, unknown>).navigator = {
        storage: {
            estimate: async () => ({ usage: 12 * 1024 * 1024, quota: 60 * 1024 * 1024 }),
            persisted: async () => false,
            persist: async () => true
        }
    };
});

describe('localStorage 旧项目 → IndexedDB 无损迁移', () => {
    it('确认写入 IndexedDB 并回读一致后才删除 localStorage 老键', async () => {
        const raw = await projectJSON({ assetId: 'img_old' });
        fakeStorage.setItem('canvas_autosave_v2', raw);
        const db = await import('../src/db');
        expect(await db.openDB()).toBe(true);
        const migration = await import('../src/storage-migration');
        const res = await migration.migrateLocalStorageToIndexedDB();
        expect(res.error).toBeUndefined();
        expect(res.migrated).toBe(true);
        expect(res.removed).toBe(true);
        expect(res.bytes).toBe(raw.length * 2);
        expect(fakeStorage.getItem('canvas_autosave_v2')).toBeNull();
        const { DB_AUTOSAVE, AUTOSAVE_ID } = await import('../src/constants');
        const saved = await db.storeGet<{ data: string }>(DB_AUTOSAVE, AUTOSAVE_ID);
        expect(saved?.data).toBe(raw);
    });

    it('写入失败时保留 localStorage 老键，防止丢失已有作品', async () => {
        const raw = await projectJSON({ assetId: 'img_keep' });
        fakeStorage.setItem('canvas_autosave_v2', raw);
        fakeDb.failWrites = true;
        const db = await import('../src/db');
        await db.openDB();
        const { migrateLocalStorageToIndexedDB } = await import('../src/storage-migration');
        const res = await migrateLocalStorageToIndexedDB();
        expect(res.migrated).toBe(false);
        expect(res.error).toBeDefined();
        expect(fakeStorage.getItem('canvas_autosave_v2')).toBe(raw);
    });

    it('偏好设置等轻量键不会被当作项目数据清理', async () => {
        fakeStorage.setItem('canvas_studio_settings_v3', JSON.stringify({ theme: 'light', projectId: 'prj_1' }));
        const db = await import('../src/db');
        await db.openDB();
        const { migrateLocalStorageToIndexedDB } = await import('../src/storage-migration');
        const res = await migrateLocalStorageToIndexedDB();
        expect(res.migrated).toBe(false);
        expect(fakeStorage.getItem('canvas_studio_settings_v3')).toContain('prj_1');
    });
});

describe('Blob 资产存储与旧版 Base64 向后兼容', () => {
    it('旧版 DB_STORE Base64 数据无损迁入 Blob 仓库并清理老键', async () => {
        const db = await import('../src/db');
        await db.openDB();
        const hash = await seedAsset(db, 'img_legacy', PNG_DATA_URL);
        fakeDb.stores.get('assets')!.set('img_legacy', PNG_DATA_URL);

        const loaded = await db.loadAllAssets(['img_legacy']);
        expect(loaded.img_legacy).toBe(PNG_DATA_URL);
        expect(fakeDb.stores.get('assets')!.size).toBe(0);
        const blob = await db.idbGetBlob(hash);
        expect(blob).toBeInstanceOf(Blob);
        expect(blob!.size).toBeLessThan(PNG_DATA_URL.length);
        expect(fakeDb.stores.get('assetAliases')!.get('img_legacy')).toBe(hash);
    });

    it('putAsset 直接接收原生 Blob，getAsset 可按需读取原生 Blob 与 dataURL', async () => {
        const db = await import('../src/db');
        await db.openDB();
        const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'image/png' });
        expect(await db.putAsset('img_binary', blob)).toBe(true);
        const { state } = await import('../src/state');
        const cachedURL = state.assets.img_binary;
        expect(cachedURL).toMatch(/^data:image\/png;base64,/);
        delete state.assets.img_binary;
        const asset = await db.getAsset('img_binary');
        expect(asset?.blob).toBeInstanceOf(Blob);
        expect(asset?.blob!.size).toBe(bytes.length);
        expect(asset?.dataURL).toBe(cachedURL);
    });

    it('getAsset 兼容尚未迁移的旧 Base64 dataURL 字符串', async () => {
        const db = await import('../src/db');
        await db.openDB();
        fakeDb.stores.get('assets')!.set('img_not_migrated', PNG2_DATA_URL);
        const asset = await db.getAsset('img_not_migrated');
        expect(asset?.dataURL).toBe(PNG2_DATA_URL);
        expect(asset?.blob).toBeNull();
    });
});

describe('孤儿资产 GC 与保护锁', () => {
    async function setup() {
        const db = await import('../src/db');
        await db.openDB();
        const { state } = await import('../src/state');
        const ids: Record<string, string> = {};
        for (const name of ['current', 'otherProject', 'version', 'autosaveRef', 'undo', 'original', 'mask', 'orphan1', 'orphan2']) {
            const dataURL = name.startsWith('orphan') ? PNG2_DATA_URL : PNG_DATA_URL;
            ids[name] = await seedAsset(db, name, dataURL);
            expect(await db.putAsset(name, dataURL)).toBe(true);
        }
        // 当前内存模型引用 current + original + mask
        state.model.elements = [{
            id: 'el_1', type: 'image', x: 0, y: 0, w: 10, h: 10, rotation: 0, zIndex: 1,
            image: { assetId: 'current', originalAssetId: 'original', crop: null },
            maskAssetId: 'mask'
        }] as typeof state.model.elements;
        state.assets = {};
        fakeDb.stores.get('projects')!.set('prj_other', {
            id: 'prj_other', name: '其他项目', updated: Date.now(), data: await projectJSON({ assetId: 'otherProject' })
        });
        fakeDb.stores.get('versions')!.set('ver_1', {
            id: 'ver_1', projectId: 'prj_other', name: '快照', created: Date.now(), data: await projectJSON({ assetId: 'version' })
        });
        fakeDb.stores.get('autosave')!.set('current', {
            id: 'current', updated: Date.now(), data: await projectJSON({ assetId: 'autosaveRef' })
        });
        mocks.protectedIds = ['undo'];
        return { db, state, ids };
    }

    it('只删除无人引用的僵尸图片，保护其他项目/版本/当前工作区/撤销栈', async () => {
        const { db, state, ids } = await setup();
        const { collectOrphanAssets } = await import('../src/storage-gc');
        const res = await collectOrphanAssets();
        expect(res.skippedByLock).toBe(false);
        expect(res.deletedBlobs).toBe(1); // orphan1 与 orphan2 内容哈希相同，去重后只有 1 份 Blob
        expect(res.deletedAliases).toBe(2);
        expect(res.freedBytes).toBeGreaterThan(0);
        expect(await db.idbGetBlob(ids.orphan1)).toBeNull();
        for (const key of ['current', 'otherProject', 'version', 'autosaveRef', 'undo', 'original', 'mask']) {
            expect(fakeDb.stores.get('assetAliases')!.has(key), key).toBe(true);
            expect(await db.idbGetBlob(ids[key]), key).not.toBeNull();
        }
        // 保护锁统计的引用 ID 覆盖所有存活引用
        expect(res.protectedCount).toBeGreaterThanOrEqual(7);
        expect(state.assets.orphan1).toBeUndefined();
    });

    it('保护锁生效期间不执行 GC，避免与删除/提交并发', async () => {
        const { db, ids } = await setup();
        const gc = await import('../src/storage-gc');
        const held = await gc.withGcLock(async () => gc.collectOrphanAssets());
        expect(held?.skippedByLock).toBe(true);
        expect(fakeDb.stores.get('assetAliases')!.has('orphan1')).toBe(true);
        expect(await db.idbGetBlob(ids.orphan1)).not.toBeNull();
    });
});

describe('轻量偏好与急写兜底', () => {
    it('loadSettings 恢复项目 ID 与项目名，避免每次启动重复创建项目记录', async () => {
        fakeStorage.setItem('canvas_studio_settings_v3', JSON.stringify({
            theme: 'light', projectId: 'prj_keep', projectName: '已有作品'
        }));
        const { loadSettings } = await import('../src/db');
        const settings = loadSettings();
        expect(settings.projectId).toBe('prj_keep');
        expect(settings.projectName).toBe('已有作品');
    });

    it('beforeunload / pagehide / visibilitychange 均绑定急写兜底', () => {
        const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
        expect(main).toContain("window.addEventListener('beforeunload', emergencyFlush)");
        expect(main).toContain("window.addEventListener('pagehide', emergencyFlush)");
        expect(main).toContain("document.visibilityState === 'hidden'");
    });
});

describe('历史重复项目清理与迁移事务顺序', () => {
    it('仅清理同内容旧副本，保留当前项目、含版本快照的重复项与其他项目', async () => {
        const db = await import('../src/db');
        await db.openDB();
        const { state } = await import('../src/state');
        const contentA = await projectJSON({ assetId: 'current' });
        const contentB = await projectJSON({ assetId: 'otherProject' });
        state.projectId = 'prj_current';
        fakeDb.stores.get('projects')!.set('prj_current', { id: 'prj_current', name: '当前', updated: 300, data: contentA });
        fakeDb.stores.get('projects')!.set('prj_dup_old', { id: 'prj_dup_old', name: '旧重复', updated: 100, data: contentA });
        fakeDb.stores.get('projects')!.set('prj_dup_versioned', { id: 'prj_dup_versioned', name: '带快照', updated: 200, data: contentA });
        fakeDb.stores.get('projects')!.set('prj_other', { id: 'prj_other', name: '另一个项目', updated: 250, data: contentB });
        fakeDb.stores.get('versions')!.set('ver_keep', { id: 'ver_keep', projectId: 'prj_dup_versioned', name: '快照', created: 200, data: contentA });

        const { scanDuplicateProjects, cleanDuplicateProjects } = await import('../src/storage-gc');
        const scan = await scanDuplicateProjects();
        expect(scan.duplicates.map(d => d.id)).toEqual(['prj_dup_old']);
        expect(scan.skippedWithVersions).toBe(1);
        const res = await cleanDuplicateProjects();
        expect(res.deleted).toBe(1);
        expect(res.freedBytes).toBe(contentA.length * 2);
        expect(fakeDb.stores.get('projects')!.has('prj_dup_old')).toBe(false);
        expect(fakeDb.stores.get('projects')!.has('prj_current')).toBe(true);
        expect(fakeDb.stores.get('projects')!.has('prj_dup_versioned')).toBe(true);
        expect(fakeDb.stores.get('projects')!.has('prj_other')).toBe(true);
    });

    it('老键清理严格位于 IndexedDB 写入与回读确认之后', () => {
        const migration = readFileSync(new URL('../src/storage-migration.ts', import.meta.url), 'utf8');
        expect(migration.indexOf('storePutResult(DB_AUTOSAVE')).toBeLessThan(migration.indexOf('localStorage.removeItem(key)'));
        expect(migration.indexOf('check.data !== raw')).toBeLessThan(migration.indexOf('localStorage.removeItem(key)'));
        const db = readFileSync(new URL('../src/db.ts', import.meta.url), 'utf8');
        expect(db.indexOf('await putAsset(id, dataURL)')).toBeLessThan(db.indexOf('storeWrite(DB_STORE, store => store.clear())'));
        expect(db).toContain('if (legacyIds.length && migratedAll)');
    });
});

describe('精准存储报错诊断', () => {
    it('识别 QuotaExceededError 并输出分类占用明细', async () => {
        const diag = await import('../src/storage-diagnostics');
        const quotaErr = Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
        expect(diag.isQuotaExceededError(quotaErr)).toBe(true);
        expect(diag.isQuotaExceededError(new Error('网络错误'))).toBe(false);
        const breakdown = await diag.estimateStorageBreakdown();
        const summary = diag.formatBreakdownSummary(breakdown);
        expect(summary).toContain('当前配额已用');
        expect(summary).toContain('上限 60.0 MB');
        expect(summary).toContain('画布项目');
        expect(summary).toContain('图片资源');
        expect(summary).toContain('OCR 模型缓存');
        expect(summary).toContain('离线海报缓存');
        await diag.reportStorageFailure(quotaErr);
        expect(mocks.toasts.at(-1)).toContain('本地存储空间不足');
        expect(mocks.toasts.at(-1)).toContain('导出项目包');
    });
});
