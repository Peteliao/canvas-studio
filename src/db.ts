/* IndexedDB：内容寻址资源、项目、自动保存与版本快照存储 */
import {
    DB_NAME, DB_STORE, DB_BLOBS, DB_ALIASES, DB_PROJECTS, DB_VERSIONS, DB_FONTS, DB_AUTOSAVE,
    SETTINGS_KEY, HEX_RE
} from './constants';
import type { Settings } from './types';
import { state, imageCache } from './state';
import { toast } from './utils';
import { decodeDataURL, hashBytes } from './asset-core';

let db: IDBDatabase | null = null;
export let dbAvailable = false;

/** blob: URL 缓存：按需 ObjectURL 读取，GC 删除资源时统一释放 */
const assetObjectUrls = new Map<string, string>();

export function openDB(): Promise<boolean> {
    return new Promise(resolve => {
        if (!window.indexedDB) { resolve(false); return; }
        let req: IDBOpenDBRequest;
        try { req = indexedDB.open(DB_NAME, 5); }
        catch { resolve(false); return; }
        req.onupgradeneeded = () => {
            const d = req.result;
            if (!d.objectStoreNames.contains(DB_STORE)) d.createObjectStore(DB_STORE);
            if (!d.objectStoreNames.contains(DB_BLOBS)) d.createObjectStore(DB_BLOBS);
            if (!d.objectStoreNames.contains(DB_ALIASES)) d.createObjectStore(DB_ALIASES);
            if (!d.objectStoreNames.contains(DB_PROJECTS)) d.createObjectStore(DB_PROJECTS, { keyPath: 'id' });
            if (!d.objectStoreNames.contains(DB_VERSIONS)) d.createObjectStore(DB_VERSIONS, { keyPath: 'id' });
            if (!d.objectStoreNames.contains(DB_FONTS)) d.createObjectStore(DB_FONTS, { keyPath: 'family' });
            if (!d.objectStoreNames.contains(DB_AUTOSAVE)) d.createObjectStore(DB_AUTOSAVE, { keyPath: 'id' });
        };
        req.onsuccess = () => {
            db = req.result;
            dbAvailable = true;
            db.onversionchange = () => { try { db?.close(); } catch { /* ignore */ } db = null; dbAvailable = false; };
            resolve(true);
        };
        req.onerror = () => { dbAvailable = false; resolve(false); };
        req.onblocked = () => {
            dbAvailable = false;
            toast('本地数据库升级被其它标签页阻塞，请关闭其它标签页后刷新，以免无法保存项目', 'error');
            resolve(false);
        };
    });
}

export function idbAll(): Promise<Record<string, string>> {
    return new Promise(resolve => {
        if (!db) { resolve({}); return; }
        const out: Record<string, string> = {};
        try {
            const tx = db.transaction(DB_STORE, 'readonly');
            const store = tx.objectStore(DB_STORE);
            const keysReq = store.getAllKeys();
            const valsReq = store.getAll();
            tx.oncomplete = () => {
                keysReq.result.forEach((k, i) => { out[String(k)] = valsReq.result[i] as string; });
                resolve(out);
            };
            tx.onerror = () => resolve({});
        } catch { resolve({}); }
    });
}

function storeRequest<T>(storeName: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<T | null> {
    return new Promise(resolve => {
        if (!db || !db.objectStoreNames.contains(storeName)) { resolve(null); return; }
        try {
            const req = run(db.transaction(storeName, mode).objectStore(storeName));
            req.onsuccess = () => resolve(req.result as T);
            req.onerror = () => resolve(null);
        } catch { resolve(null); }
    });
}

/** 写入并返回真实错误（用于区分 QuotaExceededError 与一般权限错误） */
function storeWriteResult(storeName: string, run: (store: IDBObjectStore) => void): Promise<{ ok: boolean; error?: unknown }> {
    return new Promise(resolve => {
        if (!db || !db.objectStoreNames.contains(storeName)) {
            resolve({ ok: false, error: new Error('IndexedDB 不可用') });
            return;
        }
        try {
            const tx = db.transaction(storeName, 'readwrite');
            run(tx.objectStore(storeName));
            tx.oncomplete = () => resolve({ ok: true });
            const fail = (): void => resolve({ ok: false, error: tx.error || new Error('IndexedDB 写入失败') });
            tx.onerror = fail;
            tx.onabort = fail;
        } catch (e) { resolve({ ok: false, error: e }); }
    });
}
function storeWrite(storeName: string, run: (store: IDBObjectStore) => void): Promise<boolean> {
    return storeWriteResult(storeName, run).then(r => r.ok);
}
export function storeGet<T>(name: string, key: IDBValidKey): Promise<T | null> {
    return storeRequest<T>(name, 'readonly', store => store.get(key));
}
export function storeKeys(name: string): Promise<IDBValidKey[]> {
    return new Promise(resolve => {
        if (!db || !db.objectStoreNames.contains(name)) { resolve([]); return; }
        try {
            const r = db.transaction(name, 'readonly').objectStore(name).getAllKeys();
            r.onsuccess = () => resolve(r.result || []);
            r.onerror = () => resolve([]);
        } catch { resolve([]); }
    });
}
/** 单事务批量删除，避免逐个删除产生大量事务与竞态 */
export function storeDeleteKeys(storeName: string, keys: IDBValidKey[]): Promise<{ ok: boolean; error?: unknown }> {
    if (!keys.length) return Promise.resolve({ ok: true });
    return storeWriteResult(storeName, store => { for (const k of keys) store.delete(k); });
}

export function idbPutBlob(hash: string, blob: Blob): Promise<boolean> {
    return storeWrite(DB_BLOBS, store => store.put(blob, hash));
}
export function idbGetBlob(hash: string): Promise<Blob | null> {
    return storeRequest<Blob>(DB_BLOBS, 'readonly', store => store.get(hash));
}
export function idbAllBlobs(): Promise<Record<string, Blob>> {
    return new Promise(resolve => {
        if (!db || !db.objectStoreNames.contains(DB_BLOBS)) { resolve({}); return; }
        try {
            const tx = db.transaction(DB_BLOBS, 'readonly');
            const store = tx.objectStore(DB_BLOBS);
            const keysReq = store.getAllKeys();
            const valsReq = store.getAll();
            tx.oncomplete = () => {
                const out: Record<string, Blob> = {};
                keysReq.result.forEach((k, i) => { out[String(k)] = valsReq.result[i] as Blob; });
                resolve(out);
            };
            tx.onerror = () => resolve({});
        } catch { resolve({}); }
    });
}
export function idbPutAlias(id: string, hash: string): Promise<boolean> {
    return storeWrite(DB_ALIASES, store => store.put(hash, id));
}
export function idbAllAliases(): Promise<Record<string, string>> {
    return new Promise(resolve => {
        if (!db || !db.objectStoreNames.contains(DB_ALIASES)) { resolve({}); return; }
        try {
            const tx = db.transaction(DB_ALIASES, 'readonly');
            const store = tx.objectStore(DB_ALIASES);
            const keysReq = store.getAllKeys();
            const valsReq = store.getAll();
            tx.oncomplete = () => {
                const out: Record<string, string> = {};
                keysReq.result.forEach((k, i) => { out[String(k)] = String(valsReq.result[i]); });
                resolve(out);
            };
            tx.onerror = () => resolve({});
        } catch { resolve({}); }
    });
}

export function blobToDataURL(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('资源读取失败'));
        reader.readAsDataURL(blob);
    });
}

/** 写入资源：优先原生二进制 Blob 按 SHA-256 去重；兼容传入旧版 Base64 dataURL 字符串 */
export async function putAsset(id: string, data: string | Blob): Promise<boolean> {
    let dataURL: string;
    let rawBlob: Blob | null = null;
    if (typeof data === 'string') {
        dataURL = data;
    } else {
        rawBlob = data;
        try { dataURL = await blobToDataURL(data); }
        catch { state.hiddenAssetsDirty.add(id); return false; }
    }
    state.assets[id] = dataURL;
    imageCache.delete(dataURL);
    if (!dbAvailable || !dataURL.startsWith('data:')) {
        state.hiddenAssetsDirty.add(id);
        return false;
    }
    try {
        const decoded = rawBlob ? null : decodeDataURL(dataURL);
        const bytes = rawBlob ? new Uint8Array(await rawBlob.arrayBuffer()) : decoded!.bytes;
        const mime = (rawBlob?.type || decoded!.mime || 'application/octet-stream').toLowerCase();
        const hash = await hashBytes(bytes);
        const blob = rawBlob && rawBlob.type.toLowerCase() === mime
            ? rawBlob
            : new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime });
        if (!await idbGetBlob(hash)) {
            if (!await idbPutBlob(hash, blob)) throw new Error('blob 写入失败');
        }
        if (id !== hash && !await idbPutAlias(id, hash)) throw new Error('alias 写入失败');
        state.assets[hash] = dataURL;
        state.hiddenAssetsDirty.delete(id);
        return true;
    } catch {
        state.hiddenAssetsDirty.add(id);
        return false;
    }
}

/** 按需读取单个资源：优先原生 Blob，兼容旧版 Base64 dataURL 字符串 */
export async function getAsset(id: string): Promise<{ id: string; blob: Blob | null; dataURL: string | null } | null> {
    if (state.assets[id]) return { id, blob: null, dataURL: state.assets[id] };
    if (!dbAvailable) return null;
    const alias = await storeGet<string>(DB_ALIASES, id);
    const hash = alias || id;
    const blob = await idbGetBlob(hash);
    if (blob) {
        try {
            const dataURL = await blobToDataURL(blob);
            state.assets[id] = dataURL;
            state.assets[hash] = dataURL;
            return { id, blob, dataURL };
        } catch { return { id, blob, dataURL: null }; }
    }
    const legacy = await storeGet<string>(DB_STORE, id);
    if (typeof legacy === 'string' && legacy.startsWith('data:')) {
        state.assets[id] = legacy;
        return { id, blob: null, dataURL: legacy };
    }
    return null;
}

/** 为渲染路径按需补齐资源 dataURL（同步读取 state.assets 前调用） */
export async function ensureAssets(ids: Iterable<string>): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const id of new Set(ids)) {
        if (!id) continue;
        const asset = await getAsset(id);
        if (asset?.dataURL) out[id] = asset.dataURL;
    }
    return out;
}

/** 获取可复用的 blob: 对象 URL；GC 删除资源时会自动 revoke */
export async function assetObjectURL(id: string): Promise<string | null> {
    const cached = assetObjectUrls.get(id);
    if (cached) return cached;
    let blob: Blob | null = null;
    if (state.assets[id]?.startsWith('data:')) {
        try {
            const d = decodeDataURL(state.assets[id]);
            blob = new Blob([d.bytes.slice().buffer as ArrayBuffer], { type: d.mime });
        } catch { /* ignore */ }
    } else {
        blob = (await getAsset(id))?.blob || null;
    }
    if (!blob || typeof URL === 'undefined' || !URL.createObjectURL) return null;
    const url = URL.createObjectURL(blob);
    assetObjectUrls.set(id, url);
    return url;
}

export function revokeAssetObjectURLs(ids: Iterable<string>): void {
    for (const id of ids) {
        const url = assetObjectUrls.get(id);
        if (url) { try { URL.revokeObjectURL(url); } catch { /* ignore */ } assetObjectUrls.delete(id); }
    }
}

/**
 * 启动时恢复资源：原生 Blob + 别名 + 旧版 Base64 dataURL 无损迁移。
 * referencedIds 传入时只把被引用的资源解码进内存；但旧版 Base64 记录仍全部安全迁入 Blob 仓库。
 */
export async function loadAllAssets(referencedIds?: Iterable<string>): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    if (!dbAvailable) return out;
    const refs = referencedIds ? new Set(referencedIds) : null;
    const aliases = await idbAllAliases();
    const wantedHashes = new Set<string>();
    if (refs) {
        for (const [id, hash] of Object.entries(aliases)) {
            if (refs.has(id) || refs.has(hash)) wantedHashes.add(hash);
        }
        for (const id of refs) wantedHashes.add(id);
    }
    const decoded: Record<string, string> = {};
    for (const [hash, blob] of Object.entries(await idbAllBlobs())) {
        if (refs && !wantedHashes.has(hash)) continue;
        try { decoded[hash] = await blobToDataURL(blob); } catch { /* 损坏资源跳过，不阻塞画布 */ }
    }
    Object.assign(out, decoded);
    Object.entries(aliases).forEach(([id, hash]) => { if (decoded[hash]) out[id] = decoded[hash]; });

    // 旧版 DB_STORE 的 Base64 dataURL：只迁移仍被引用的记录；全部确认成功后才清空老键
    const legacy = await idbAll();
    const legacyIds = Object.keys(legacy);
    let migratedAll = true;
    for (const [id, dataURL] of Object.entries(legacy)) {
        if (typeof dataURL !== 'string' || !dataURL.startsWith('data:')) continue;
        // refs 存在时，未被任何项目/版本/撤销栈引用的旧 Base64 记录属于孤儿，无需迁入 Blob 仓库
        if (refs && !refs.has(id) && !wantedHashes.has(id)) continue;
        if (!refs || refs.has(id)) out[id] = dataURL;
        if (!await putAsset(id, dataURL)) migratedAll = false;
    }
    if (legacyIds.length && migratedAll) await storeWrite(DB_STORE, store => store.clear());
    return out;
}

export function idbClear(): Promise<boolean> {
    return Promise.all([
        storeWrite(DB_STORE, store => store.clear()),
        storeWrite(DB_BLOBS, store => store.clear()),
        storeWrite(DB_ALIASES, store => store.clear()),
        storeWrite(DB_PROJECTS, store => store.clear()),
        storeWrite(DB_VERSIONS, store => store.clear()),
        storeWrite(DB_FONTS, store => store.clear()),
        storeWrite(DB_AUTOSAVE, store => store.clear())
    ]).then(results => results.every(Boolean));
}
/** 通用 object store 操作：项目列表、自动保存与版本快照 */
export function storeAll<T>(name: string): Promise<T[]> {
    return new Promise(resolve => {
        if (!db || !db.objectStoreNames.contains(name)) { resolve([]); return; }
        try {
            const r = db.transaction(name, 'readonly').objectStore(name).getAll();
            r.onsuccess = () => resolve((r.result as T[]) || []);
            r.onerror = () => resolve([]);
        } catch { resolve([]); }
    });
}
export function storePutResult(name: string, value: unknown): Promise<{ ok: boolean; error?: unknown }> {
    return storeWriteResult(name, store => store.put(value));
}
export function storePut(name: string, value: unknown): Promise<boolean> {
    return storePutResult(name, value).then(r => r.ok);
}
export function storeDelete(name: string, key: string): Promise<boolean> {
    return storeWrite(name, store => store.delete(key));
}
export function saveSettings(settings: Settings = state.settings): boolean {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); return true; }
    catch { return false; }
}
export function loadSettings(): Settings {
    const s: Settings = {
        theme: 'light', contrast: 'normal', hudMode: 'simple', snap: true, grid: false, rulers: true,
        guides: true, guideLines: true, gridSize: 20, alignBase: 'selection', inspectorVisible: true, inspectorFolded: false,
        measureSize: true, measureCanvas: true, measureGap: true, measureAlign: true, measureGuide: true,
        activeTab: 'design', recentColors: [], palette: [], projectId: null, projectName: '未命名设计',
        bucketFillColor: '#4f6bff', bucketStrokeColor: '#1c2230',
        hotkeyProfile: 'illustrator', hotkeyOverrides: {},
        dimUnit: 'px', dimPxPerUnit: 1, dimScaleRatio: 1, dimContinuous: false
    };
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (!raw) return s;
        const o = JSON.parse(raw) as Record<string, unknown>;
        if (o && typeof o === 'object') {
            (Object.keys(s) as (keyof Settings)[]).forEach(k => {
                const v = o[k];
                if (v !== undefined && typeof v === typeof s[k]) (s as unknown as Record<string, unknown>)[k] = v;
            });
            // projectId / projectName 默认值为 null，typeof 比对会漏掉字符串，需显式恢复以免每次启动重复建项目
            if (typeof o.projectId === 'string' && o.projectId) s.projectId = o.projectId;
            if (typeof o.projectName === 'string' && o.projectName) s.projectName = o.projectName;
            if (Array.isArray(o.recentColors)) s.recentColors = (o.recentColors as unknown[]).filter((c): c is string => typeof c === 'string' && HEX_RE.test(c)).slice(0, 16);
            if (Array.isArray(o.palette)) s.palette = (o.palette as unknown[]).filter((c): c is string => typeof c === 'string' && HEX_RE.test(c)).slice(0, 32);
        }
    } catch { /* 使用默认设置 */ }
    if (s.bucketFillColor !== 'none' && !HEX_RE.test(s.bucketFillColor)) s.bucketFillColor = '#4f6bff';
    if (s.bucketStrokeColor !== 'none' && !HEX_RE.test(s.bucketStrokeColor)) s.bucketStrokeColor = '#1c2230';
    if (s.contrast !== 'high') s.contrast = 'normal';
    if (s.hudMode !== 'precise') s.hudMode = 'simple';
    if (s.hotkeyProfile !== 'photoshop' && s.hotkeyProfile !== 'illustrator') s.hotkeyProfile = 'illustrator';
    if (!s.hotkeyOverrides || typeof s.hotkeyOverrides !== 'object' || Array.isArray(s.hotkeyOverrides)) s.hotkeyOverrides = {};
    else {
        const clean: Record<string, string> = {};
        Object.keys(s.hotkeyOverrides).forEach(k => {
            const v = s.hotkeyOverrides[k];
            if (typeof v === 'string' && v.length <= 120) clean[k] = v;
        });
        s.hotkeyOverrides = clean;
    }
    return s;
}
