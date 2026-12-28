/* 孤儿资产 GC：只删除没有任何项目/版本/当前工作区/撤销栈引用的图片资源 */
import { DB_ALIASES, DB_BLOBS, DB_STORE, DB_AUTOSAVE, DB_PROJECTS, DB_VERSIONS, imageCache } from './constants';
import { state } from './state';
import type { Model } from './types';
import { idbAll, idbAllAliases, idbAllBlobs, revokeAssetObjectURLs, storeAll, storeDeleteKeys } from './db';
import { collectUsedAssetIds } from './project-assets';

export interface OrphanGcResult {
    deletedBlobs: number;
    deletedAliases: number;
    deletedLegacy: number;
    freedBytes: number;
    protectedCount: number;
    skippedByLock: boolean;
}

let gcRunning = false;
export function isGcRunning(): boolean { return gcRunning; }

/** 保护锁：避免项目删除、清理动作与 GC 并发，或 GC 期间撤销栈变化引发误删 */
export async function withGcLock<T>(fn: () => Promise<T>): Promise<T | null> {
    if (gcRunning) return null;
    gcRunning = true;
    try { return await fn(); }
    finally { gcRunning = false; }
}

function collectIdsFromSnapshot(raw: unknown, out: Set<string>): void {
    if (typeof raw !== 'string') return;
    try {
        const parsed = JSON.parse(raw) as Model;
        if (!parsed || typeof parsed !== 'object') return;
        for (const id of collectUsedAssetIds(parsed)) if (id) out.add(id);
    } catch { /* 损坏快照不参与引用统计，但也不会因此删除仍在使用的资源 */ }
}

function collectMemoryRefs(out: Set<string>): void {
    for (const id of collectUsedAssetIds(state.model)) if (id) out.add(id);
    // 系统剪贴板中的图片元素也可能在稍后被粘贴回画布
    if (state.clipboard?.length) {
        for (const id of collectUsedAssetIds({ elements: state.clipboard } as unknown as Model)) if (id) out.add(id);
    }
    for (const id of state.hiddenAssetsDirty) if (id) out.add(id);
}

async function collectProtectedIds(extra: Iterable<string> = []): Promise<Set<string>> {
    const refs = new Set<string>();
    for (const id of extra) if (id) refs.add(id);
    collectMemoryRefs(refs);
    const [autosaves, projects, versions, historyIds] = await Promise.all([
        storeAll<{ data?: string }>(DB_AUTOSAVE),
        storeAll<{ data?: string }>(DB_PROJECTS),
        storeAll<{ data?: string }>(DB_VERSIONS),
        import('./history').then(m => m.historyProtectedAssetIds()).catch(() => [] as string[])
    ]);
    autosaves.forEach(a => collectIdsFromSnapshot(a?.data, refs));
    projects.forEach(p => collectIdsFromSnapshot(p?.data, refs));
    versions.forEach(v => collectIdsFromSnapshot(v?.data, refs));
    for (const id of historyIds) if (id) refs.add(id);
    return refs;
}

/**
 * 扫描全部已保存项目、版本快照、自动保存、当前内存模型（含剪贴板与待落盘资源）
 * 以及完整撤销/重做历史栈；未被任何一处引用的 Blob、别名与旧版 Base64 记录统一清理。
 */
export async function collectOrphanAssets(options?: { protectedIds?: Iterable<string> }): Promise<OrphanGcResult> {
    const empty: OrphanGcResult = { deletedBlobs: 0, deletedAliases: 0, deletedLegacy: 0, freedBytes: 0, protectedCount: 0, skippedByLock: false };
    return (await withGcLock(async () => {
        const extra = options?.protectedIds || [];
        const [refs, aliases, blobs, legacy] = await Promise.all([
            collectProtectedIds(extra),
            idbAllAliases(),
            idbAllBlobs(),
            idbAll()
        ]);
        // 异步扫描期间用户可能提交/撤销：删除前二次校验保护集，确保新引用绝对不会被删
        const freshRefs = await collectProtectedIds(extra);
        for (const id of refs) freshRefs.add(id);

        const keptAliases = new Map<string, string>();
        const deletedAliasIds: string[] = [];
        for (const [id, hash] of Object.entries(aliases)) {
            if (freshRefs.has(id) || freshRefs.has(hash)) keptAliases.set(id, String(hash));
            else deletedAliasIds.push(id);
        }
        const keptHashes = new Set<string>(freshRefs);
        keptAliases.forEach(hash => keptHashes.add(hash));
        const deletedBlobHashes = Object.keys(blobs).filter(hash => !keptHashes.has(hash));
        const deletedLegacyKeys = Object.keys(legacy).filter(id => !freshRefs.has(id));

        let freedBytes = 0;
        const [aliasDel, blobDel, legacyDel] = await Promise.all([
            storeDeleteKeys(DB_ALIASES, deletedAliasIds),
            storeDeleteKeys(DB_BLOBS, deletedBlobHashes),
            storeDeleteKeys(DB_STORE, deletedLegacyKeys)
        ]);
        if (!aliasDel.ok || !blobDel.ok || !legacyDel.ok) {
            return { ...empty, protectedCount: freshRefs.size };
        }
        const removedIds = new Set([...deletedAliasIds, ...deletedBlobHashes, ...deletedLegacyKeys]);
        revokeAssetObjectURLs(removedIds);
        for (const id of removedIds) {
            const url = state.assets[id];
            if (url) imageCache.delete(url);
            if (!freshRefs.has(id)) delete state.assets[id];
        }
        for (const hash of deletedBlobHashes) {
            const size = blobs[hash]?.size || 0;
            freedBytes += size;
            const url = state.assets[hash];
            if (url) imageCache.delete(url);
            if (!freshRefs.has(hash)) delete state.assets[hash];
        }
        deletedAliasIds.forEach(id => { freedBytes += (id.length + String(aliases[id] || '').length) * 2; });
        deletedLegacyKeys.forEach(id => { freedBytes += (id.length + String(legacy[id] || '').length) * 2; });
        return {
            deletedBlobs: deletedBlobHashes.length,
            deletedAliases: deletedAliasIds.length,
            deletedLegacy: deletedLegacyKeys.length,
            freedBytes,
            protectedCount: freshRefs.size,
            skippedByLock: false
        };
    })) ?? { ...empty, skippedByLock: true };
}
