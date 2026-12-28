import { FAV_KEY, LEGACY_KEY, OCR_NO_PRELOAD_KEY, SELFTEST_KEY, SETTINGS_KEY, STORAGE_KEY, TEXT_LAYOUT_REV_KEY, VERSION } from './constants';
import { state } from './state';
import { $, appConfirm, appPrompt, downloadBlob, pickFile, toast, uid } from './utils';
import { normalizeZ, snapshotJSON } from './model';
import { applySnapshot, resetHistoryWithSave } from './history';
import { idbClear, putAsset, saveSettings } from './db';
import { ensureProjectId, persistCurrentProject, renderProjectPanels, resetTransientUIState } from './projects';
import { collectUsedAssetIds } from './project-assets';
import { buildProjectPackage, parseProjectBytesAsync } from './project-package';
import { syncActivePageToModel } from './page-model';
import { runBusy } from './busy';
import type { Settings } from './types';

export async function exportConfig(): Promise<void> {
    const name = await appPrompt('请输入保存的项目名称：', '设计项目', { title: '保存项目' });
    if (!name) return;
    normalizeZ();
    syncActivePageToModel(state.model);
    // 仅打包仍被引用的资源，避免历史图片让项目文件持续膨胀
    const assets: Record<string, string> = {};
    collectUsedAssetIds(state.model).forEach(id => { if (state.assets[id]) assets[id] = state.assets[id]; });
    const payload = {
        version: VERSION,
        name: state.projectName || state.model.name || '未命名设计',
        canvas: state.model.canvas,
        elements: state.model.elements,
        guides: state.model.guides || [],
        components: state.model.components,
        pages: state.model.pages,
        activePageId: state.model.activePageId,
        assets
    };
    const safeName = name.replace(/[\\/:*?"<>|]/g, '_');
    downloadBlob(new Blob([JSON.stringify(payload)], { type: 'application/json' }), safeName + '.canvas');
    toast('已保存为 .canvas JSON（图片内联，跨设备迁移建议导出项目包）', 'success');
}

/** 自包含项目包：结构 JSON + 原始图片二进制，资源 ID 复用内容哈希可跨项目去重 */
export async function exportProjectPackage(ext: 'cstudio' | 'zip'): Promise<void> {
    const name = await appPrompt('请输入项目名称：', state.projectName || '设计项目', { title: '导出项目包' });
    if (!name) return;
    normalizeZ();
    const safeName = name.replace(/[\\/:*?"<>|]/g, '_');
    const bytes = buildProjectPackage(state.model, state.assets, name.trim());
    downloadBlob(new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
        { type: 'application/zip' }), `${safeName}.${ext}`);
    const count = collectUsedAssetIds(state.model).filter(id => !!state.assets[id]).length;
    toast(`项目包已导出（.${ext}，含 ${count} 个资源）`, 'success');
}

export function importConfig(): void {
    $<HTMLInputElement>('imageInput').value = '';
    pickFile('.canvas,.json,.cstudio,.zip').then(file => file && importProjectFile(file));
}

export async function importProjectFile(file: File): Promise<void> {
    return runBusy(async () => {
    try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const imported = await parseProjectBytesAsync(bytes, () => uid('img'));
        imported.name = imported.name || file.name.replace(/\.[^.]+$/, '') || '未命名设计';
        await ensureProjectId();
        const sourceProjectId = state.projectId;
        const sourceSnapshot = snapshotJSON();
        if (!await persistCurrentProject()) return;
        for (const [id, data] of Object.entries(imported.assets || {})) {
            if (!await putAsset(id, data)) {
                toast('项目资源保存失败，已停止导入；请检查浏览器存储权限后重试', 'error');
                return;
            }
        }
        if (state.projectId !== sourceProjectId || snapshotJSON() !== sourceSnapshot) {
            toast('导入已取消：项目在载入期间发生变化，请重新导入', 'error');
            return;
        }
        const projectId = uid('prj');
        const settings: Settings = { ...state.settings, projectId, projectName: imported.name };
        if (!saveSettings(settings)) { toast('项目归属设置保存失败，已停止导入', 'error'); return; }
        state.projectId = projectId;
        state.projectName = imported.name;
        state.settings = settings;
        resetTransientUIState();
        if (!applySnapshot(JSON.stringify({ ...imported, assets: undefined }))) return;
        resetHistoryWithSave();
        const saved = await persistCurrentProject();
        await renderProjectPanels();
        if (saved) toast('项目载入成功', 'success');
        else toast('项目已载入，但项目列表保存失败，请立即导出文件备份', 'error');
    } catch (e) {
        toast('无法打开文件：' + (e as Error).message, 'error');
    }
    });
}

export async function resetToDefault(): Promise<void> {
    const ok = await appConfirm('确定要恢复默认设置吗？当前所有更改将丢失（建议先「保存项目」）。', { title: '恢复默认设置' });
    if (!ok) return;
    try {
        [STORAGE_KEY, LEGACY_KEY, SETTINGS_KEY, TEXT_LAYOUT_REV_KEY, FAV_KEY, SELFTEST_KEY, OCR_NO_PRELOAD_KEY]
            .forEach(key => localStorage.removeItem(key));
    } catch { /* ignore */ }
    await idbClear();
    location.reload();
}