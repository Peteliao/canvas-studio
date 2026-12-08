/* IndexedDB：内容寻址资源、项目与版本快照存储 */
import { DB_NAME, DB_STORE, DB_BLOBS, DB_ALIASES, DB_PROJECTS, DB_VERSIONS, DB_FONTS, SETTINGS_KEY, HEX_RE } from './constants';
import type { Settings } from './types';
import { state, imageCache } from './state';
import { decodeDataURL, hashBytes } from './asset-core';

let db: IDBDatabase | null = null;
export let dbAvailable = false;

export function openDB(): Promise<boolean> {
    return new Promise(resolve => {
        if (!window.indexedDB) { resolve(false); return; }
        let req: IDBOpenDBRequest;
        try { req = indexedDB.open(DB_NAME, 4); }
        catch { resolve(false); return; }
        req.onupgradeneeded = () => {
            const d = req.result;
            if (!d.objectStoreNames.contains(DB_STORE)) d.createObjectStore(DB_STORE);
            if (!d.objectStoreNames.contains(DB_BLOBS)) d.createObjectStore(DB_BLOBS);
            if (!d.objectStoreNames.contains(DB_ALIASES)) d.createObjectStore(DB_ALIASES);
            if (!d.objectStoreNames.contains(DB_PROJECTS)) d.createObjectStore(DB_PROJECTS, { keyPath: 'id' });
            if (!d.objectStoreNames.contains(DB_VERSIONS)) d.createObjectStore(DB_VERSIONS, { keyPath: 'id' });
            if (!d.objectStoreNames.contains(DB_FONTS)) d.createObjectStore(DB_FONTS, { keyPath: 'family' });
        };
        req.onsuccess = () => { db = req.result; dbAvailable = true; resolve(true); };
        req.onerror = () => { dbAvailable = false; resolve(false); };
        req.onblocked = () => { dbAvailable = false; resolve(false); };
    });
}

/** 旧版 resources store：仅用于读取历史 dataURL 并迁移，不再写入新资源 */
export function idbPut(id: string, value: string): Promise<boolean> {
    return new Promise(resolve => {
        if (!db) { resolve(false); return; }
        try {
            const tx = db.transaction(DB_STORE, 'readwrite');
            tx.objectStore(DB_STORE).put(value, id);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
        } catch { resolve(false); }
    });
}
export function idbGet(id: string): Promise<string | null> {
    return new Promise(resolve => {
        if (!db) { resolve(null); return; }
        try {
            const tx = db.transaction(DB_STORE, 'readonly');
            const r = tx.objectStore(DB_STORE).get(id);
            r.onsuccess = () => resolve((r.result as string) || null);
            r.onerror = () => resolve(null);
        } catch { resolve(null); }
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
function storeWrite(storeName: string, run: (store: IDBObjectStore) => void): Promise<boolean> {
    return new Promise(resolve => {
        if (!db || !db.objectStoreNames.contains(storeName)) { resolve(false); return; }
        try {
            const tx = db.transaction(storeName, 'readwrite');
            run(tx.objectStore(storeName));
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
        } catch { resolve(false); }
    });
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

function blobToDataURL(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('资源读取失败'));
        reader.readAsDataURL(blob);
    });
}

/** 写入资源：二进制 Blob 按 SHA-256 去重，元素 ID 仅作为别名指向同一份内容 */
export async function putAsset(id: string, dataURL: string): Promise<boolean> {
    state.assets[id] = dataURL;
    imageCache.delete(dataURL);
    if (!dbAvailable || typeof dataURL !== 'string' || !dataURL.startsWith('data:')) {
        state.hiddenAssetsDirty.add(id);
        return false;
    }
    try {
        const { bytes, mime } = decodeDataURL(dataURL);
        const hash = await hashBytes(bytes);
        if (!await idbGetBlob(hash)) {
            if (!await idbPutBlob(hash, new Blob([bytes.slice()], { type: mime }))) throw new Error('blob 写入失败');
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

/** 启动时恢复资源：Blobs + 别名 + 旧版 dataURL 自动迁移 */
export async function loadAllAssets(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    if (!dbAvailable) return out;
    const decoded: Record<string, string> = {};
    for (const [hash, blob] of Object.entries(await idbAllBlobs())) {
        try { decoded[hash] = await blobToDataURL(blob); } catch { /* 损坏资源跳过，不阻塞画布 */ }
    }
    Object.assign(out, decoded);
    const aliases = await idbAllAliases();
    Object.entries(aliases).forEach(([id, hash]) => { if (decoded[hash]) out[id] = decoded[hash]; });
    const legacy = await idbAll();
    for (const [id, dataURL] of Object.entries(legacy)) {
        if (typeof dataURL !== 'string' || !dataURL.startsWith('data:')) continue;
        out[id] = dataURL;
        await putAsset(id, dataURL);
    }
    if (Object.keys(legacy).length) await storeWrite(DB_STORE, store => store.clear());
    return out;
}

export function idbClear(): Promise<boolean> {
    return Promise.all([
        storeWrite(DB_STORE, store => store.clear()),
        storeWrite(DB_BLOBS, store => store.clear()),
        storeWrite(DB_ALIASES, store => store.clear())
    ]).then(results => results.every(Boolean));
}
/** 通用 object store 操作：项目列表与版本快照 */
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
export function storePut(name: string, value: unknown): Promise<boolean> {
    return storeWrite(name, store => store.put(value));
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
        theme: 'light', contrast: 'normal', snap: true, grid: false, rulers: true,
        guides: true, guideLines: true, gridSize: 20, alignBase: 'selection', inspectorVisible: true, inspectorFolded: false,
        measureSize: true, measureCanvas: true, measureGap: true, measureAlign: true, measureGuide: true,
        activeTab: 'design', recentColors: [], palette: [], projectId: null, projectName: '未命名设计',
        bucketFillColor: '#4f6bff', bucketStrokeColor: '#1c2230'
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
            if (Array.isArray(o.recentColors)) s.recentColors = (o.recentColors as unknown[]).filter((c): c is string => typeof c === 'string' && HEX_RE.test(c)).slice(0, 16);
            if (Array.isArray(o.palette)) s.palette = (o.palette as unknown[]).filter((c): c is string => typeof c === 'string' && HEX_RE.test(c)).slice(0, 32);
        }
    } catch { /* 使用默认设置 */ }
    if (s.bucketFillColor !== 'none' && !HEX_RE.test(s.bucketFillColor)) s.bucketFillColor = '#4f6bff';
    if (s.bucketStrokeColor !== 'none' && !HEX_RE.test(s.bucketStrokeColor)) s.bucketStrokeColor = '#1c2230';
    return s;
}
