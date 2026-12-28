/* 存储空间精准诊断、持久化优先级申请与缓存释放 */
import { CACHE_PREFIX, DB_AUTOSAVE, DB_FONTS, DB_PROJECTS, DB_VERSIONS } from './constants';
import { idbAll, idbAllAliases, idbAllBlobs, storeAll } from './db';
import { toast } from './utils';

export interface StorageBreakdown {
    quota: number;
    usage: number;
    persisted: boolean;
    tinyQuota: boolean;
    localStorageBytes: number;
    autosaveBytes: number;
    projectsBytes: number;
    versionsBytes: number;
    assetsBytes: number;
    fontsBytes: number;
    ocrBytes: number;
    ocrTiers: { tiny: number; small: number; medium: number; shared: number };
    posterCacheBytes: number;
    posterCacheEntries: number;
    shellCacheBytes: number;
    otherBytes: number;
}

export function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function isQuotaExceededError(error: unknown): boolean {
    if (!error) return false;
    const e = error as { name?: string; code?: number; message?: string };
    if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
    if (e.code === 22 || e.code === 1014) return true;
    return typeof e.message === 'string' && /quota|配额|存储空间不足|storage.*full/i.test(e.message);
}

export function localStorageBytes(): number {
    let total = 0;
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key) continue;
            // UTF-16 存储按每字符 2 字节粗估
            total += (key.length + (localStorage.getItem(key) || '').length) * 2;
        }
    } catch { /* 隐私模式 */ }
    return total;
}

const textBytes = (text: string): number => text.length * 2;
const valueBytes = (value: unknown): number => {
    if (!value) return 0;
    if (value instanceof Blob) return value.size;
    if (value instanceof ArrayBuffer) return value.byteLength;
    if (typeof value === 'string') return textBytes(value);
    try { return textBytes(JSON.stringify(value)); } catch { return 0; }
};

async function cacheStorageBreakdown(): Promise<{ posterBytes: number; posterEntries: number; shellBytes: number }> {
    if (typeof caches === 'undefined') return { posterBytes: 0, posterEntries: 0, shellBytes: 0 };
    let posterBytes = 0, posterEntries = 0, shellBytes = 0;
    let keys: string[] = [];
    try { keys = await caches.keys(); } catch { return { posterBytes: 0, posterEntries: 0, shellBytes: 0 }; }
    for (const name of keys) {
        if (!name.startsWith(CACHE_PREFIX)) continue;
        const isPoster = name.endsWith('-poster');
        let cache: Cache;
        try { cache = await caches.open(name); } catch { continue; }
        let reqs: readonly Request[];
        try { reqs = await cache.keys(); } catch { continue; }
        for (const req of reqs.slice(0, 120)) {
            try {
                const res = await cache.match(req);
                if (!res) continue;
                const len = Number(res.headers.get('content-length') || 0);
                const size = Number.isFinite(len) && len > 0 ? len : (await res.clone().blob()).size;
                if (isPoster) { posterBytes += size; posterEntries++; }
                else shellBytes += size;
            } catch { /* 单条缓存无法读取不影响统计 */ }
        }
    }
    return { posterBytes, posterEntries, shellBytes };
}

/** 统计各类本地持久化占用，并合并浏览器 navigator.storage.estimate() */
export async function estimateStorageBreakdown(): Promise<StorageBreakdown> {
    let quota = 0, usage = 0, persisted = false;
    try {
        if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
            const est = await navigator.storage.estimate();
            quota = est.quota || 0;
            usage = est.usage || 0;
        }
        if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
            persisted = await navigator.storage.persisted();
        }
    } catch { /* 隐私模式或不支持 */ }

    const emptyOcr = { totalBytes: 0, tiers: { tiny: 0, small: 0, medium: 0, shared: 0 } };
    const [projects, versions, autosave, blobs, aliases, legacy, fonts, ocr, cachesInfo] = await Promise.all([
        storeAll<{ data?: string }>(DB_PROJECTS),
        storeAll<{ data?: string }>(DB_VERSIONS),
        storeAll<{ data?: string }>(DB_AUTOSAVE),
        idbAllBlobs(),
        idbAllAliases(),
        idbAll(),
        storeAll<{ data?: ArrayBuffer }>(DB_FONTS),
        import('./ocr').then(m => m.getOcrCacheStats()).catch(() => emptyOcr),
        cacheStorageBreakdown()
    ] satisfies [
        Promise<{ data?: string }[]>, Promise<{ data?: string }[]>, Promise<{ data?: string }[]>,
        Promise<Record<string, Blob>>, Promise<Record<string, string>>, Promise<Record<string, string>>,
        Promise<{ data?: ArrayBuffer }[]>,
        Promise<{ totalBytes: number; tiers: { tiny: number; small: number; medium: number; shared: number } }>,
        Promise<{ posterBytes: number; posterEntries: number; shellBytes: number }>
    ]);
    const projectsBytes = projects.reduce((sum, p) => sum + valueBytes(p?.data), 0);
    const versionsBytes = versions.reduce((sum, v) => sum + valueBytes(v?.data), 0);
    const autosaveBytes = autosave.reduce((sum, a) => sum + valueBytes(a?.data), 0);
    const assetsBytes = Object.values(blobs).reduce((sum, b) => sum + (b?.size || 0), 0)
        + Object.entries(aliases).reduce((sum, [k, v]) => sum + textBytes(k + String(v)), 0)
        + Object.entries(legacy).reduce((sum, [k, v]) => sum + textBytes(k + String(v)), 0);
    const fontsBytes = fonts.reduce((sum, f) => sum + (f?.data?.byteLength || 0), 0);
    const localBytes = localStorageBytes();
    const known = localBytes + autosaveBytes + projectsBytes + versionsBytes + assetsBytes
        + fontsBytes + ocr.totalBytes + cachesInfo.posterBytes + cachesInfo.shellBytes;
    const otherBytes = Math.max(0, usage - known);
    return {
        quota, usage, persisted,
        tinyQuota: quota > 0 && quota < 80 * 1024 * 1024,
        localStorageBytes: localBytes,
        autosaveBytes, projectsBytes, versionsBytes, assetsBytes, fontsBytes,
        ocrBytes: ocr.totalBytes, ocrTiers: ocr.tiers,
        posterCacheBytes: cachesInfo.posterBytes, posterCacheEntries: cachesInfo.posterEntries,
        shellCacheBytes: cachesInfo.shellBytes, otherBytes
    };
}

/** 生成人类可读的占用分解，用于面板与报错弹窗 */
export function formatBreakdownSummary(b: StorageBreakdown): string {
    const parts = [
        `画布项目 ${formatBytes(b.autosaveBytes + b.projectsBytes + b.versionsBytes)}`,
        `图片资源 ${formatBytes(b.assetsBytes)}`,
        `OCR 模型缓存 ${formatBytes(b.ocrBytes)}`,
        `离线海报缓存 ${formatBytes(b.posterCacheBytes)}`,
        `应用与字体缓存 ${formatBytes(b.shellCacheBytes + b.fontsBytes + b.localStorageBytes)}`
    ];
    const head = b.quota > 0
        ? `当前配额已用 ${formatBytes(Math.max(b.usage, b.autosaveBytes + b.projectsBytes + b.versionsBytes + b.assetsBytes + b.ocrBytes + b.posterCacheBytes + b.shellCacheBytes + b.fontsBytes + b.localStorageBytes))} / 上限 ${formatBytes(b.quota)}`
        : '当前浏览器未报告存储配额';
    const mode = b.tinyQuota
        ? '（配额极小，可能处于无痕/隐私模式）'
        : b.persisted ? '（已开启持久存储保护）' : '（未开启持久存储保护，空间紧张时可能被浏览器清理）';
    return `${head}${mode}：${parts.join(' · ')}`;
}

/** 存储写入失败时的精准提示：明确告知是谁占满了空间 */
export async function reportStorageFailure(error?: unknown, context = '保存'): Promise<void> {
    const b = await estimateStorageBreakdown().catch(() => null);
    const quota = isQuotaExceededError(error);
    const head = quota ? '本地存储空间不足' : `本地存储${context}失败`;
    const detail = b ? formatBreakdownSummary(b) : '无法读取存储配额明细（浏览器可能处于隐私模式）';
    toast(`${head}：${detail}。请立即用「导出项目包」备份，再到「项目 → 存储空间管理」按需清理。`, 'error');
}

let persistRequested = false;
/** 启动合适时机静默申请持久存储，提升浏览器持久优先级（不影响任何编辑行为） */
export async function requestPersistentStorage(): Promise<boolean> {
    if (persistRequested) return false;
    persistRequested = true;
    try {
        if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
        return await navigator.storage.persist();
    } catch { return false; }
}

/** 一键清理模板高清大图离线缓存（-poster Cache） */
export async function clearPosterCaches(): Promise<{ deleted: number; freedBytes: number }> {
    if (typeof caches === 'undefined') return { deleted: 0, freedBytes: 0 };
    const before = await cacheStorageBreakdown();
    let deleted = 0;
    try {
        const keys = (await caches.keys()).filter(k => k.startsWith(CACHE_PREFIX) && k.endsWith('-poster'));
        for (const key of keys) { if (await caches.delete(key)) deleted++; }
    } catch { /* ignore */ }
    return { deleted, freedBytes: before.posterBytes };
}
