/* 多项目与版本快照（IndexedDB） */
import { DB_PROJECTS, DB_VERSIONS } from './constants';
import { state } from './state';
import { $, uid, iconEl, toast, appPrompt, appConfirm } from './utils';
import { ensureAssets, storeAll, storeGet, storePut, storePutResult, storeDelete, saveSettings } from './db';
import { defaultModel, snapshotJSON, validateProject } from './model';
import { collectUsedAssetIds } from './project-assets';
import { renderPageStrip } from './pages';
import { applySnapshot, commit, flushAutosave, resetHistoryWithSave } from './history';
import { collectOrphanAssets } from './storage-gc';
import { formatBytes, reportStorageFailure } from './storage-diagnostics';
import { renderAll, syncCanvasSize } from './render';
import { syncBackgroundControls, updateUI } from './panel';
import { resetView } from './view';
import { refreshStudioUI } from './tools';
import { finishTextEdit } from './richtext';
import { findMatchingProject, projectContentSignature } from './project-binding';
import type { Settings } from './types';

interface ProjectRecord { id: string; name: string; updated: number; data: string; }
interface VersionRecord { id: string; projectId: string; name: string; created: number; data: string; }

let projectSaveTimer: number | undefined;
let projectIdPromise: Promise<void> | undefined;
let flushPromise: Promise<boolean> | null = null;
let flushQueued = false;

export function queueProjectSave(): void {
    clearTimeout(projectSaveTimer);
    projectSaveTimer = window.setTimeout(() => { void persistCurrentProject(); }, 700);
}
/**
 * 页面卸载/切后台前取消排队中的延迟保存并立即落盘。
 * 多事件去重复用同一次在途急写，但若急写期间又有新提交，则在前一次完成后继续补写最新状态，
 * 绝不因去重吞掉未完成的急写；若事务失败则允许下次事件重新发起。
 */
export function flushProjectSave(): Promise<boolean> {
    clearTimeout(projectSaveTimer);
    if (flushPromise) { flushQueued = true; return flushPromise; }
    flushPromise = (async () => {
        let ok = false;
        do {
            flushQueued = false;
            await flushAutosave();
            ok = await persistCurrentProject();
        } while (flushQueued && ok);
        return ok;
    })().finally(() => { flushPromise = null; flushQueued = false; });
    return flushPromise;
}
export async function persistCurrentProject(): Promise<boolean> {
    if (!state.projectId || !state.model) return false;
    const record: ProjectRecord = {
        id: state.projectId, name: state.projectName, updated: Date.now(), data: snapshotJSON()
    };
    const res = await storePutResult(DB_PROJECTS, record);
    if (!res.ok) {
        await reportStorageFailure(res.error, '项目保存');
        toast('项目列表保存失败，请用「保存项目」导出文件备份', 'error');
    }
    return res.ok;
}
export function ensureProjectId(): Promise<void> {
    if (state.projectId) {
        // 设置里恢复的项目 ID 可能在项目列表中尚无记录（旧存档 / 被清理），幂等补写一次，避免每次启动重建新项目
        if (projectIdPromise) return projectIdPromise;
        projectIdPromise = (async () => {
            const id = state.projectId;
            if (id && !await storeGet<ProjectRecord>(DB_PROJECTS, id)) await persistCurrentProject();
        })().finally(() => { projectIdPromise = undefined; });
        return projectIdPromise;
    }
    if (projectIdPromise) return projectIdPromise;
    projectIdPromise = bindProjectId().finally(() => { projectIdPromise = undefined; });
    return projectIdPromise;
}
async function bindProjectId(): Promise<void> {
    const items = await storeAll<ProjectRecord>(DB_PROJECTS);
    const current = snapshotJSON();
    const autosave = validateProject(JSON.parse(current));
    const match = findMatchingProject(items, current, data => {
        try {
            const project = validateProject(JSON.parse(data));
            return projectContentSignature(project) === projectContentSignature(autosave);
        } catch { return false; }
    });
    if (match) {
        state.projectId = match.id;
        state.projectName = match.name;
    } else {
        state.projectId = uid('prj');
        state.projectName = state.model && state.model.name ? state.model.name : '未命名设计';
    }
    state.settings.projectId = state.projectId;
    state.settings.projectName = state.projectName;
    saveSettings();
    await persistCurrentProject();
}
export async function renderProjectPanels(): Promise<void> {
    await ensureProjectId();
    renderProjectList(); renderVersionList();
}
function renderProjectList(): void {
    const host = $('projectList');
    void storeAll<ProjectRecord>(DB_PROJECTS).then(items => {
        host.textContent = '';
        items.sort((a, b) => b.updated - a.updated);
        if (!items.length) {
            const d = document.createElement('div'); d.className = 'list-empty'; d.textContent = '暂无其他项目'; host.appendChild(d); return;
        }
        items.forEach(p => {
            const row = document.createElement('div');
            row.className = 'project-row' + (p.id === state.projectId ? ' current' : '');
            const ic = document.createElement('div'); ic.className = 'project-icon'; ic.appendChild(iconEl('folder'));
            const meta = document.createElement('div'); meta.className = 'project-meta';
            const t = document.createElement('div'); t.className = 'project-title'; t.textContent = p.name;
            const sub = document.createElement('div'); sub.className = 'project-sub';
            sub.textContent = new Date(p.updated).toLocaleString('zh-CN');
            meta.appendChild(t); meta.appendChild(sub);
            row.appendChild(ic); row.appendChild(meta);
            if (p.id !== state.projectId) {
                const open = document.createElement('button'); open.className = 'mini-btn'; open.textContent = '打开';
                open.addEventListener('click', () => { void switchProject(p.id); }); row.appendChild(open);
            } else {
                const cur = document.createElement('span'); cur.className = 'mini-btn'; cur.textContent = '当前'; row.appendChild(cur);
            }
            const ren = document.createElement('button'); ren.className = 'mini-btn'; ren.title = '重命名'; ren.textContent = '改名';
            ren.addEventListener('click', () => { void renameProject(p.id, p.name); }); row.appendChild(ren);
            const del = document.createElement('button'); del.className = 'mini-btn danger'; del.title = '删除'; del.textContent = '删';
            del.addEventListener('click', () => { void deleteProject(p.id, p.name); }); row.appendChild(del);
            host.appendChild(row);
        });
    });
}
function renderVersionList(): void {
    const host = $('versionList');
    void storeAll<VersionRecord>(DB_VERSIONS).then(items => {
        host.textContent = '';
        const mine = items.filter(v => v.projectId === state.projectId).sort((a, b) => b.created - a.created);
        if (!mine.length) {
            const d = document.createElement('div'); d.className = 'list-empty'; d.textContent = '还没有版本快照'; host.appendChild(d); return;
        }
        mine.forEach(v => {
            const row = document.createElement('div'); row.className = 'version-row';
            const ic = document.createElement('div'); ic.className = 'version-icon'; ic.appendChild(iconEl('snapshot'));
            const meta = document.createElement('div'); meta.className = 'version-meta';
            const t = document.createElement('div'); t.className = 'version-title'; t.textContent = v.name;
            const sub = document.createElement('div'); sub.className = 'version-sub';
            sub.textContent = new Date(v.created).toLocaleString('zh-CN');
            meta.appendChild(t); meta.appendChild(sub);
            row.appendChild(ic); row.appendChild(meta);
            const rest = document.createElement('button'); rest.className = 'mini-btn'; rest.textContent = '恢复';
            rest.addEventListener('click', () => { void restoreVersion(v.id, v.name); }); row.appendChild(rest);
            const del = document.createElement('button'); del.className = 'mini-btn danger'; del.textContent = '删';
            del.addEventListener('click', () => { void deleteVersion(v.id); }); row.appendChild(del);
            host.appendChild(row);
        });
    });
}
/** 切换/新建项目时复位所有与旧文档绑定的临时交互状态 */
export function resetTransientUIState(): void {
    state.selection = [];
    state.guideSel = null;
    state.nodeSel = null;
    state.pen = null;
    state.transformMode = false;
    state.isolating = false;
    state.stylePickSource = null;
    state.mirrorPending = false;
    state.mirrorCopy = false;
    state.bucketFromEyedropper = false;
    state.interaction = null;
    state.isTextEditing = false;
    state.editingId = null;
    state.layerPick = null;
    state.boxCache = null;
    state.snapLines = [];
    state.pinch = null;
    state.touchPoints.clear();
}

export async function newProject(): Promise<void> {
    const name = await appPrompt('新项目名称：', '未命名设计', { title: '新建项目' });
    if (!name) return;
    await ensureProjectId();
    if (!await persistCurrentProject()) return;
    const projectId = uid('prj'), projectName = name.trim() || '未命名设计';
    const settings: Settings = { ...state.settings, projectId, projectName };
    if (!saveSettings(settings)) { toast('项目归属设置保存失败，请检查浏览器存储权限', 'error'); return; }
    state.projectId = projectId; state.projectName = projectName; state.settings = settings;
    state.model = defaultModel(); state.model.name = state.projectName;
    resetTransientUIState();
    renderAll(); syncCanvasSize(); syncBackgroundControls(); renderPageStrip(); resetView(); updateUI();
    resetHistoryWithSave();
    if (!await persistCurrentProject()) { await renderProjectPanels(); return; }
    await renderProjectPanels();
    toast('已新建项目：' + state.projectName, 'success');
}
export async function switchProject(id: string): Promise<void> {
    const ok = await appConfirm('切换项目会载入该项目的画布，当前未导出的更改会自动保存。继续吗？', { title: '切换项目' });
    if (!ok) return;
    await ensureProjectId();
    await flushAutosave();
    if (!await persistCurrentProject()) return;
    const items = await storeAll<ProjectRecord>(DB_PROJECTS);
    const p = items.find(x => x.id === id);
    if (!p) { toast('项目不存在', 'error'); return; }
    let parsed;
    try { parsed = validateProject(JSON.parse(p.data)); }
    catch { toast('项目数据已损坏，无法打开', 'error'); return; }
    await ensureAssets(collectUsedAssetIds(parsed));
    resetTransientUIState();
    if (!applySnapshot(p.data)) return;
    const settings: Settings = { ...state.settings, projectId: p.id, projectName: p.name };
    if (!saveSettings(settings)) { toast('项目归属设置保存失败，请检查浏览器存储权限', 'error'); return; }
    state.projectId = p.id; state.projectName = p.name; state.settings = settings;
    resetHistoryWithSave();
    await renderProjectPanels(); toast('已切换到：' + p.name, 'success');
}
export async function renameProject(id: string, oldName: string): Promise<void> {
    const name = await appPrompt('项目名称：', oldName, { title: '重命名项目' });
    if (!name) return;
    const items = await storeAll<ProjectRecord>(DB_PROJECTS);
    const p = items.find(x => x.id === id); if (!p) return;
    p.name = name.trim() || p.name; p.updated = Date.now();
    if (!await storePut(DB_PROJECTS, p)) { toast('项目重命名失败，请检查浏览器存储权限', 'error'); return; }
    if (id === state.projectId) {
        state.projectName = p.name; state.model.name = p.name;
        state.settings.projectName = p.name; saveSettings(); refreshStudioUI();
    }
    renderProjectList(); toast('已重命名', 'success');
}
export async function deleteProject(id: string, name: string): Promise<void> {
    if (id === state.projectId) { toast('不能删除当前项目，请先切换到其他项目', 'error'); return; }
    const ok = await appConfirm(`确定删除项目「${name}」吗？此操作不可撤销。`, { title: '删除项目' });
    if (!ok) return;
    if (!await storeDelete(DB_PROJECTS, id)) { toast('项目删除失败，请检查浏览器存储权限', 'error'); return; }
    const versions = await storeAll<VersionRecord>(DB_VERSIONS);
    let cleanupFailed = false;
    for (const v of versions.filter(v => v.projectId === id)) {
        if (!await storeDelete(DB_VERSIONS, v.id)) cleanupFailed = true;
    }
    // 删除项目后自动回收不再被任何项目/版本/撤销栈引用的孤儿图片
    const gc = await collectOrphanAssets();
    renderProjectList();
    if (cleanupFailed) toast('项目已删除，但部分版本快照清理失败', 'error');
    else if (gc.freedBytes > 0) toast(`项目已删除，并回收 ${gc.deletedBlobs} 个孤儿图片资源（释放 ${formatBytes(gc.freedBytes)}）`, 'success');
    else toast('项目已删除', 'success');
}
export async function createVersion(): Promise<void> {
    await ensureProjectId();
    const name = await appPrompt('版本名称：', '版本 ' + new Date().toLocaleString('zh-CN'), { title: '创建版本快照' });
    if (!name) return;
    const res = await storePutResult(DB_VERSIONS, {
        id: uid('ver'), projectId: state.projectId, name: name.trim() || '版本快照',
        created: Date.now(), data: snapshotJSON()
    });
    if (!res.ok) {
        await reportStorageFailure(res.error, '版本快照保存');
        toast('版本保存失败，请检查浏览器存储权限', 'error');
        return;
    }
    renderVersionList(); toast('版本快照已创建', 'success');
}
export async function restoreVersion(id: string, name: string): Promise<void> {
    const ok = await appConfirm(`确定恢复到「${name}」吗？系统会先自动备份当前内容；恢复后仍可撤销。`, { title: '恢复版本' });
    if (!ok) return;
    if (state.isTextEditing) finishTextEdit();
    commit();
    await ensureProjectId();
    const projectId = state.projectId;
    if (!projectId) return;
    if (!await persistCurrentProject()) return;
    const before = snapshotJSON();
    const items = await storeAll<VersionRecord>(DB_VERSIONS);
    const v = items.find(x => x.id === id); if (!v) { toast('版本不存在', 'error'); return; }
    let restored;
    try { restored = validateProject(JSON.parse(v.data)); }
    catch { toast('版本数据已损坏，无法恢复', 'error'); return; }
    if (state.projectId !== projectId || snapshotJSON() !== before) {
        toast('恢复已取消：项目在载入期间发生变化，请重新操作', 'error');
        return;
    }
    if (before === v.data) { toast('当前内容与该版本一致，无需恢复', 'success'); return; }
    const backup: VersionRecord = {
        id: uid('ver'), projectId, name: `恢复前自动备份 · ${name}`.slice(0, 80),
        created: Date.now(), data: before
    };
    if (!await storePut(DB_VERSIONS, backup)) {
        toast('恢复前自动备份保存失败，已取消恢复；请检查浏览器存储权限', 'error');
        return;
    }
    if (state.projectId !== projectId || snapshotJSON() !== before) {
        toast('恢复已取消：项目在备份期间发生变化，请重新操作', 'error');
        return;
    }
    await ensureAssets(collectUsedAssetIds(restored));
    if (!applySnapshot(v.data)) return;
    commit();
    if (!await persistCurrentProject()) return;
    await renderProjectPanels();
    toast(`已恢复版本：${name}（可用撤销返回恢复前）`, 'success');
}
export async function deleteVersion(id: string): Promise<void> {
    const ok = await appConfirm('确定删除这个版本快照吗？', { title: '删除版本' });
    if (!ok) return;
    if (!await storeDelete(DB_VERSIONS, id)) { toast('版本删除失败，请检查浏览器存储权限', 'error'); return; }
    const gc = await collectOrphanAssets();
    renderVersionList();
    toast(gc.freedBytes > 0 ? `版本已删除，并回收释放 ${formatBytes(gc.freedBytes)}` : '版本已删除', 'success');
}
