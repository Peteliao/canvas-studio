/* 启动入口 */
import '@fontsource-variable/noto-sans-sc';
import '@fontsource-variable/noto-serif-sc';
import './builtin-fonts.css';
import '@fontsource-variable/playfair-display/wght.css';
import '@fontsource-variable/space-grotesk/wght.css';
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/syne/wght.css';
import { LEGACY_KEY, TEXT_LAYOUT_REV, TEXT_LAYOUT_REV_KEY } from './constants';
import { state } from './state';
import { $, toast } from './utils';
import { openDB, loadSettings } from './db';
import { migrateLocalStorageToIndexedDB } from './storage-migration';
import { formatBytes, requestPersistentStorage } from './storage-diagnostics';
import { defaultModel } from './model';
import { allModelElements } from './page-model';
import { loadAuto, resetHistory, resetHistoryWithSave, updateUndoRedoButtons, scheduleCommit } from './history';
import { renderAll, syncCanvasSize, syncTransform, repairTextFit, refitAllTextAfterFonts } from './render';
import { syncBackgroundControls, updateUI, updateCurveGradientStops } from './panel';
import { applyTheme, applyViewSettings } from './theme';
import { fitToScreen } from './view';
import { updateGeoLockButton } from './selection';
import { initCanvasInteraction } from './interaction';
import { initContextMenu } from './contextmenu';
import { initCropInteraction } from './cropper';
import { bindDelegates, bindTouch, bindAccessibility, renderShortcuts } from './actions';
import { bindHotkeys } from './shortcuts';
import { bindDropImport, bindPasteImport } from './clipboard';
import { setTool, switchTab, syncInspectorFold, syncInspectorDrawer, syncContextbarOverflow } from './tools';
import { bindSelectionTools } from './selectiontools';
import { renderSwatches, renderAssetPresets, applyStrokeGradientStops } from './swatches';
import { renderLayerList } from './layerlist';
import { renderComponentLibrary } from './components';
import { renderProjectPanels, flushProjectSave } from './projects';
import { initRail } from './rail';
import { initTablePanel } from './tablepanel';
import { initDimensionPanel } from './dimensionpanel';
import { initGradientEditors } from './gradeditor';
import { updateElementGradientStops } from './styles';
import { updateCurveStrokeGradientStops } from './panel';
import { upgradeEditableSvgs } from './svg-edit';
import { bindLineCapControls } from './linecap-ui';
import { initUpdateCheck } from './update';
import { initCustomFonts } from './fonts';
import { renderPageStrip } from './pages';
import { initGlobalErrorLogging, logError } from './logger';

function registerOffline(): void {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    const register = (): void => {
        // 新版本 SW 进入 waiting 后保持待命，仅在用户点击「立即更新」时由 update.ts 触发接管
        void navigator.serviceWorker.register('./sw.js').catch(() => { /* 离线或不支持时静默降级为普通网页 */ });
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
}

async function boot(): Promise<void> {
    initGlobalErrorLogging(msg => toast(msg, 'error'));
    registerOffline();
    state.settings = loadSettings();
    await openDB();
    const migration = await migrateLocalStorageToIndexedDB();
    if (migration.migrated && migration.removed) {
        toast(`已将 ${formatBytes(migration.bytes)} 旧版本地存档无损迁移到 IndexedDB`, 'success');
    } else if (migration.error && !migration.migrated) {
        toast('旧版本地存档迁移未完成，原数据已保留：' + (migration.error as Error).message, 'error');
    }
    await initCustomFonts();
    const hadLegacy = !!localStorage.getItem(LEGACY_KEY);
    const loaded = await loadAuto();
    if (loaded) {
        resetHistory();
        if (hadLegacy) toast('检测到旧版本存档：本次使用全新数据格式，旧存档未加载', 'error');
    } else {
        state.model = defaultModel();
        resetHistoryWithSave();
        if (hadLegacy) {
            try { localStorage.removeItem(LEGACY_KEY); } catch { /* ignore */ }
            toast('已启用全新数据格式，旧版本存档不兼容并已清理', 'error');
        }
    }
    upgradeEditableSvgs(state.model.elements, state.assets);
    state.model.components?.forEach(component => upgradeEditableSvgs(component.elements, state.assets));
    state.projectId = state.settings.projectId;
    state.projectName = state.settings.projectName || state.model.name || '未命名设计';
    state.model.name = state.projectName;
    state.activeTab = state.settings.activeTab || 'design';
    syncCanvasSize();
    renderPageStrip();
    syncBackgroundControls();
    applyTheme();
    applyViewSettings();
    const allTextEls = (): typeof state.model.elements => allModelElements(state.model);
    renderAll();
    // 文档排版修订：旧版本文档加载后自动强制重测全部文字并保存
    const textRev = Number(localStorage.getItem(TEXT_LAYOUT_REV_KEY) || 0);
    if (textRev < TEXT_LAYOUT_REV) {
        if (repairTextFit(allTextEls(), true, true)) renderAll();
        scheduleCommit(0);
        try { localStorage.setItem(TEXT_LAYOUT_REV_KEY, String(TEXT_LAYOUT_REV)); } catch { /* ignore */ }
    }
    // 字体子集可能晚于首屏加载：对每个文字按实际字体重测，并自动保存修正后的尺寸
    refitAllTextAfterFonts(allTextEls());
    if (typeof document.fonts !== 'undefined' && document.fonts.ready) {
        // 内置字体异步加载后强制重测文本框，避免回退字体测出的高度被缓存保留
        void document.fonts.ready.then(() => {
            if (repairTextFit(allTextEls(), true, true)) { renderAll(); scheduleCommit(0); }
            refitAllTextAfterFonts(allTextEls());
        });
    }
    initGradientEditors({ fill: updateElementGradientStops, curve: updateCurveGradientStops, stroke: applyStrokeGradientStops, curveStroke: updateCurveStrokeGradientStops });
    updateUI();
    updateUndoRedoButtons();
    updateGeoLockButton();
    initCanvasInteraction();
    initContextMenu();
    initCropInteraction();
    bindSelectionTools();
    bindDelegates();
    bindLineCapControls();
    initRail();
    initTablePanel();
    initDimensionPanel();
    bindHotkeys();
    bindDropImport();
    bindPasteImport();
    bindTouch();
    bindAccessibility();
    initUpdateCheck();
    setTool('select');
    renderSwatches();
    renderAssetPresets();
    renderComponentLibrary();
    renderShortcuts();
    renderLayerList();
    switchTab(state.activeTab);
    $('inspector').classList.toggle('collapsed', !state.settings.inspectorVisible);
    syncInspectorFold();
    fitToScreen();   // 检查器/标尺布局定型后再适应屏幕，避免 pan/zoom 与 DOM 变换错位
    syncInspectorDrawer();
    syncContextbarOverflow();
    window.addEventListener('resize', () => {
        syncTransform();
        syncInspectorFold();
        syncContextbarOverflow();
    });
    // 检查器收起/展开改变工作区尺寸（不触发 window.resize），用 ResizeObserver 同步标尺与标注
    if (typeof ResizeObserver !== 'undefined') {
        let roQueued = false;
        new ResizeObserver(() => {
            if (roQueued) return;
            roQueued = true;
            requestAnimationFrame(() => { roQueued = false; syncTransform(); });
        }).observe($('viewport'));
    }
    // 急写兜底：beforeunload / pagehide / 切后台都可能打断异步落盘，统一去重后立即保存
    const emergencyFlush = (): void => { void flushProjectSave(); };
    window.addEventListener('beforeunload', emergencyFlush);
    window.addEventListener('pagehide', emergencyFlush);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') emergencyFlush();
    });
    setTimeout(() => { void renderProjectPanels(); }, 300);
    // 启动空闲时静默申请持久存储优先级，避免浏览器在空间紧张时优先清理本站数据
    setTimeout(() => { void requestPersistentStorage(); }, 1500);
}

function safeBoot(): void {
    void boot().catch(e => {
        logError((e as Error).message || '启动失败', 'boot');
        toast('启动失败：' + (e as Error).message + '。请刷新页面或导出本地存档备份', 'error');
    });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', safeBoot);
else safeBoot();
