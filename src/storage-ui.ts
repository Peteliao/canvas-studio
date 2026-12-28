/* 「项目 → 存储空间管理」面板：占用诊断与一键安全释放 */
import { $opt, appConfirm, toast } from './utils';
import {
    clearPosterCaches, estimateStorageBreakdown, formatBreakdownSummary,
    formatBytes, requestPersistentStorage
} from './storage-diagnostics';
import { cleanDuplicateProjects, collectOrphanAssets, scanDuplicateProjects } from './storage-gc';
import { historyProtectedAssetIds } from './history';
import { clearOcrTierCache } from './ocr';
import type { OcrTier } from './ocr-core';

export async function renderStorageUsage(): Promise<void> {
    const host = $opt('storageUsage');
    if (!host) return;
    host.textContent = '正在统计本地存储占用…';
    const [b, dups] = await Promise.all([estimateStorageBreakdown(), scanDuplicateProjects()]);
    const detail = [
        `项目 ${formatBytes(b.autosaveBytes + b.projectsBytes + b.versionsBytes)}（自动保存 ${formatBytes(b.autosaveBytes)}）`,
        `图片资源 ${formatBytes(b.assetsBytes)}`,
        `OCR 模型：Tiny ${formatBytes(b.ocrTiers.tiny)} · Small ${formatBytes(b.ocrTiers.small)} · Medium ${formatBytes(b.ocrTiers.medium)} · 共享字典 ${formatBytes(b.ocrTiers.shared)}`,
        `离线海报缓存 ${formatBytes(b.posterCacheBytes)}（${b.posterCacheEntries} 张）`,
        `偏好设置 ${formatBytes(b.localStorageBytes)} · 应用与字体缓存 ${formatBytes(b.shellCacheBytes + b.fontsBytes)}`,
        dups.duplicates.length
            ? `历史重复项目 ${dups.duplicates.length} 条，可释放 ${formatBytes(dups.freedBytes)}${dups.skippedWithVersions ? `（另有 ${dups.skippedWithVersions} 条因含版本快照已保护）` : ''}`
            : ''
    ].filter(Boolean).join('\n');
    host.textContent = `${formatBreakdownSummary(b)}\n${detail}`;
    host.style.whiteSpace = 'pre-line';
    const persistBtn = $opt<HTMLButtonElement>('btnStoragePersist');
    if (persistBtn) persistBtn.style.display = b.persisted || !navigator.storage?.persist ? 'none' : '';
    const dupBtn = $opt<HTMLButtonElement>('btnStorageCleanDup');
    if (dupBtn) dupBtn.style.display = dups.duplicates.length ? '' : 'none';
}

export async function handleCleanDuplicateProjects(): Promise<void> {
    const scan = await scanDuplicateProjects();
    if (!scan.duplicates.length) { toast('未发现可清理的历史重复项目', 'success'); await renderStorageUsage(); return; }
    const ok = await appConfirm(`发现 ${scan.duplicates.length} 条历史重复项目记录（约 ${formatBytes(scan.freedBytes)}）。仅删除内容完全相同、无版本快照引用且非当前打开的项目，保留最新副本；不影响已画内容。继续清理吗？`, { title: '清理历史重复项目' });
    if (!ok) return;
    const res = await cleanDuplicateProjects();
    if (res.skippedByLock) { toast('清理正在进行中，请稍后再试', 'info'); return; }
    if (res.deleted > 0) await collectOrphanAssets({ protectedIds: historyProtectedAssetIds() });
    toast(res.deleted > 0
        ? `已清理 ${res.deleted} 条重复项目，释放 ${formatBytes(res.freedBytes)}${res.skippedWithVersions ? `；另保护 ${res.skippedWithVersions} 条含版本快照的重复项` : ''}`
        : '没有可清理的重复项目', 'success');
    await renderStorageUsage();
}

export async function handleStorageGc(): Promise<void> {
    const gc = await collectOrphanAssets({ protectedIds: historyProtectedAssetIds() });
    if (gc.skippedByLock) { toast('清理正在进行中，请稍后再试', 'info'); return; }
    if (gc.freedBytes === 0) {
        toast(`未发现孤儿资产（已保护 ${gc.protectedCount} 个在引用资源）`, 'success');
    } else {
        toast(`已清理 ${gc.deletedBlobs} 个僵尸图片、${gc.deletedAliases} 条别名，释放 ${formatBytes(gc.freedBytes)}`, 'success');
    }
    await renderStorageUsage();
}

export async function handleClearPoster(): Promise<void> {
    const ok = await appConfirm('清理模板高清大图离线缓存（`-poster` Cache）？不会影响已画内容与已保存项目，联网浏览模板时会按需重新缓存。', { title: '清理离线海报缓存' });
    if (!ok) return;
    const res = await clearPosterCaches();
    toast(res.deleted ? `已清理 ${res.deleted} 个海报缓存，释放约 ${formatBytes(res.freedBytes)}` : '没有可清理的模板海报缓存', 'success');
    await renderStorageUsage();
}

export async function handleClearOcr(tier: string): Promise<void> {
    if (tier !== 'tiny' && tier !== 'small' && tier !== 'medium') return;
    const label = tier.toUpperCase();
    const ok = await appConfirm(`释放 ${label} 档位 OCR 离线模型缓存？不影响已画内容和已保存项目；下次使用该档位识别时需重新下载模型。`, { title: '释放 OCR 模型缓存' });
    if (!ok) return;
    const freed = await clearOcrTierCache(tier as OcrTier);
    toast(freed > 0 ? `已释放 ${label} 模型缓存 ${formatBytes(freed)}` : `${label} 档位暂无本地模型缓存`, 'success');
    await renderStorageUsage();
}

export async function handleStoragePersist(): Promise<void> {
    const granted = await requestPersistentStorage();
    toast(granted ? '已开启浏览器持久存储保护，项目数据将获得更高保留优先级' : '浏览器未授予持久存储权限，仍可正常使用并建议定期导出项目包', granted ? 'success' : 'info');
    await renderStorageUsage();
}
