/* 历史、自动保存与载入：历史栈仅存内存，磁盘只持久化当前最新项目状态 */
import { AUTOSAVE_ID, DB_AUTOSAVE, STORAGE_KEY, VERSION, MAX_HISTORY } from './constants';
import { state } from './state';
import { $, toast, uid } from './utils';
import { syncModelComponents } from './component-core';
import { validateProject, snapshotJSON, normalizeZ } from './model';
import { allModelElements } from './page-model';
import { collectUsedAssetIds } from './project-assets';
import { renderPageStrip } from './pages';
import { dbAvailable, ensureAssets, loadAllAssets, putAsset, storeGet, storePutResult } from './db';
import { reportStorageFailure } from './storage-diagnostics';
import { migrateLocalStorageToIndexedDB } from './storage-migration';
import { renderAll, syncCanvasSize, syncElement, repairTextFit, refitAllTextAfterFonts } from './render';
import { syncBackgroundControls, updateUI } from './panel';
import { queueProjectSave } from './projects';
import { resetLinkSnapshots, syncLinkedOnCommit } from './linked';
import { flushAssetSet } from './asset-storage';

let undoStack: string[] = [];
let historyIndex = -1;
let isApplyingHistory = false;
let commitTimer: number | undefined;
let assetFlushWarningShown = false;
let autosavePending: string | null = null;
let autosaveInFlight: Promise<void> | null = null;
let lastStorageErrorAt = 0;

/** 外部数据建模后立即修复欠高文本框，避免旧尺寸进入历史快照 */
function repairLoadedTextFit(tighten = false): void {
    repairTextFit(allModelElements(state.model), tighten);
}

/** 当前历史指针快照是否包含指定元素（新建文字取消退出时判断是否需要写入删除记录） */
export function historyContainsElement(id: string): boolean {
    if (historyIndex < 0) return false;
    try {
        const snap = JSON.parse(undoStack[historyIndex]) as { elements?: { id?: string }[] };
        return Array.isArray(snap.elements) && snap.elements.some(e => !!e && e.id === id);
    } catch {
        return false;
    }
}

/** 当前历史指针的快照 JSON（未初始化时返回 null） */
export function headSnapshotJSON(): string | null {
    return historyIndex >= 0 ? undoStack[historyIndex] : null;
}

/** 完整撤销/重做历史栈中仍被引用的资源 ID：GC 保护锁的核心依据 */
export function historyProtectedAssetIds(): string[] {
    const used = new Set<string>();
    for (const snap of undoStack) {
        try {
            for (const id of collectUsedAssetIds(JSON.parse(snap))) if (id) used.add(id);
        } catch { /* 坏快照忽略 */ }
    }
    return Array.from(used);
}

export function updateUndoRedoButtons(): void {
    $('btnUndo').style.opacity = historyIndex > 0 ? '1' : '0.35';
    $('btnRedo').style.opacity = historyIndex < undoStack.length - 1 ? '1' : '0.35';
}

async function handleAutosaveFailure(error: unknown): Promise<void> {
    const now = Date.now();
    if (now - lastStorageErrorAt < 8000) return;
    lastStorageErrorAt = now;
    await reportStorageFailure(error, '自动保存');
}

/** 合并高频写入：同一时刻只保留最新快照在途，避免连续提交放大存储压力 */
function kickAutosave(): void {
    if (autosaveInFlight || autosavePending === null || !dbAvailable) return;
    const data = autosavePending;
    autosavePending = null;
    autosaveInFlight = storePutResult(DB_AUTOSAVE, { id: AUTOSAVE_ID, data, updated: Date.now() })
        .then(r => { if (!r.ok) void handleAutosaveFailure(r.error); })
        .catch(e => { void handleAutosaveFailure(e); })
        .finally(() => { autosaveInFlight = null; if (autosavePending !== null) kickAutosave(); });
}

/** 当前最新项目状态写入 IndexedDB（不再占用 5MB localStorage 配额） */
export function saveAuto(json: string): boolean {
    if (!dbAvailable) {
        void handleAutosaveFailure(new Error('IndexedDB 不可用，自动保存未落盘'));
        return false;
    }
    autosavePending = json;
    kickAutosave();
    return true;
}

/** 等待在途自动保存落盘（切换项目/更新前调用） */
export async function flushAutosave(): Promise<void> {
    if (autosaveInFlight) await autosaveInFlight;
    if (autosavePending !== null) {
        kickAutosave();
        if (autosaveInFlight) await autosaveInFlight;
    }
}

/** 连续滑块/输入只提交一次历史，避免 50 步被瞬间耗尽 */
export function scheduleCommit(delay?: number): void {
    clearTimeout(commitTimer);
    commitTimer = window.setTimeout(() => { commitTimer = undefined; commit(); }, delay === undefined ? 220 : delay);
}
/** 是否有等待中的防抖提交（悬停试穿前先结算，避免快照混入未提交状态） */
export function hasPendingCommit(): boolean {
    return commitTimer !== undefined;
}
export function commit(): void {
    clearTimeout(commitTimer);
    commitTimer = undefined;
    if (isApplyingHistory) return;
    // 关联副本：先按上次签名把变化成员的样式 / 尺寸传播给同组，再生成历史
    syncLinkedOnCommit();
    if (syncModelComponents(state.model, () => uid('el'))) {
        if (state.isTextEditing) {
            // 文本编辑期间只同步实例节点，避免整画布重绘提前结束输入。
            state.model.elements.forEach(el => { if (el.componentInstanceId) syncElement(el.id); });
        } else renderAll();
    }
    normalizeZ();
    const json = snapshotJSON();
    // 编辑中的防抖提交只自动保存，避免每次击键都产生一条撤销记录
    if (state.isTextEditing) { saveAuto(json); return; }
    if (historyIndex >= 0 && undoStack[historyIndex] === json) { saveAuto(json); return; }
    undoStack = undoStack.slice(0, historyIndex + 1);
    undoStack.push(json);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    historyIndex = undoStack.length - 1;
    saveAuto(json);
    updateUndoRedoButtons();
    void flushAssets();
    queueProjectSave();
    const dot = $('saveDot'); if (dot) dot.classList.remove('dirty');
}
export async function flushAssets(): Promise<void> {
    if (!state.hiddenAssetsDirty.size) return;
    const complete = await flushAssetSet(state.hiddenAssetsDirty, state.assets, (id, data) => putAsset(id, data));
    if (complete) { assetFlushWarningShown = false; return; }
    if (!assetFlushWarningShown) {
        assetFlushWarningShown = true;
        void reportStorageFailure(new Error('图片资源持久化失败'), '图片资源保存').then(() => {
            toast('部分图片资源尚未保存，请保持页面打开并立即导出项目包备份', 'error');
        });
    }
}
/** 载入快照；tightenText 仅用于外部 / 老数据，撤销重做等内部历史需保留显式固定文本框 */
export function applySnapshot(json: string, tightenText = true): boolean {
    let parsed;
    try { parsed = validateProject(JSON.parse(json)); }
    catch (e) { toast('数据载入失败：' + (e as Error).message, 'error'); return false; }
    state.isTextEditing = false;
    state.editingId = null;
    state.interaction = null;
    state.model = { ...parsed, version: VERSION, name: parsed.name || state.projectName, canvas: parsed.canvas, elements: parsed.elements, guides: parsed.guides || [], components: parsed.components };
    renderPageStrip();
    repairLoadedTextFit(tightenText);
    state.guideSel = null;
    if (parsed.assets) Object.assign(state.assets, parsed.assets);
    void ensureAssets(collectUsedAssetIds(state.model)).then(found => Object.assign(state.assets, found));
    state.selection = [];
    if (commitTimer) { clearTimeout(commitTimer); commitTimer = undefined; }
    resetLinkSnapshots();
    renderAll();
    refitAllTextAfterFonts(allModelElements(state.model));
    syncCanvasSize();
    syncBackgroundControls();
    updateUI();
    return true;
}
export function undo(): void {
    if (historyIndex <= 0) return;
    isApplyingHistory = true;
    historyIndex--;
    applySnapshot(undoStack[historyIndex], false);
    saveAuto(undoStack[historyIndex]);
    isApplyingHistory = false;
    updateUndoRedoButtons();
}
export function redo(): void {
    if (historyIndex >= undoStack.length - 1) return;
    isApplyingHistory = true;
    historyIndex++;
    applySnapshot(undoStack[historyIndex], false);
    saveAuto(undoStack[historyIndex]);
    isApplyingHistory = false;
    updateUndoRedoButtons();
}
async function restoreAutoAssets(parsed: ReturnType<typeof validateProject>): Promise<void> {
    const refs = collectUsedAssetIds(parsed);
    const stored = await loadAllAssets(refs);
    const lazy = await ensureAssets(refs);
    state.assets = Object.assign({}, stored, lazy, parsed.assets || {});
}
export async function loadAuto(): Promise<boolean> {
    let raw: string | null = null;
    let fromLegacy = false;
    if (dbAvailable) {
        const rec = await storeGet<{ data?: string }>(DB_AUTOSAVE, AUTOSAVE_ID);
        raw = typeof rec?.data === 'string' ? rec.data : null;
    }
    if (!raw) {
        try { raw = localStorage.getItem(STORAGE_KEY); fromLegacy = !!raw; } catch { /* 隐私模式忽略 */ }
    }
    if (!raw) return false;
    try {
        const parsed = validateProject(JSON.parse(raw));
        await restoreAutoAssets(parsed);
        state.model = { ...parsed, version: VERSION, name: parsed.name || state.projectName || '未命名设计', canvas: parsed.canvas, elements: parsed.elements, guides: parsed.guides || [], components: parsed.components };
        renderPageStrip();
        repairLoadedTextFit(true);
        undoStack = [snapshotJSON()];
        historyIndex = 0;
        resetLinkSnapshots();
        // 旧 localStorage 数据已成功读入后，确保完成迁移并清理老键
        if (fromLegacy && dbAvailable) void migrateLocalStorageToIndexedDB();
        return true;
    } catch (e) {
        console.warn('自动保存数据不可用：', (e as Error).message);
        toast('本地存档无法读取（' + (e as Error).message + '），已载入空白画布；原数据未被覆盖', 'error');
        return false;
    }
}
/** 载入完成后重置历史栈（boot 使用） */
export function resetHistory(): void {
    undoStack = [snapshotJSON()];
    historyIndex = 0;
    resetLinkSnapshots();
}
/** 新建/切换项目后重置历史栈并立即自动保存 */
export function resetHistoryWithSave(): void {
    resetHistory();
    saveAuto(undoStack[0]);
}
