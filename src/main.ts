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
import { defaultModel } from './model';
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
import { setTool, switchTab, syncInspectorFold } from './tools';
import { bindSelectionTools } from './selectiontools';
import { renderSwatches, renderAssetPresets, applyStrokeGradientStops } from './swatches';
import { renderLayerList } from './layerlist';
import { renderComponentLibrary } from './components';
import { renderProjectPanels, flushProjectSave } from './projects';
import { initRail } from './rail';
import { initGradientEditors } from './gradeditor';
import { updateElementGradientStops } from './styles';
import { updateCurveStrokeGradientStops } from './panel';
import { upgradeEditableSvgs } from './svg-edit';
import { bindLineCapControls } from './linecap-ui';
import { initUpdateCheck } from './update';
import { initCustomFonts } from './fonts';
import { renderPageStrip } from './pages';

function registerOffline(): void {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    const register = (): void => {
        void navigator.serviceWorker.register('./sw.js').then(reg => {
            // 检测到新版本时立即让等待中的 Service Worker 接管
            if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }).catch(() => { /* 离线或不支持时静默降级为普通网页 */ });
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
}

async function boot(): Promise<void> {
    registerOffline();
    state.settings = loadSettings();
    await openDB();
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
    const allTextEls = (): typeof state.model.elements => [
        ...state.model.elements,
        ...(state.model.components || []).flatMap(c => c.elements)
    ];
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
    window.addEventListener('resize', () => syncTransform());
    // 检查器收起/展开改变工作区尺寸（不触发 window.resize），用 ResizeObserver 同步标尺与标注
    if (typeof ResizeObserver !== 'undefined') {
        let roQueued = false;
        new ResizeObserver(() => {
            if (roQueued) return;
            roQueued = true;
            requestAnimationFrame(() => { roQueued = false; syncTransform(); });
        }).observe($('viewport'));
    }
    window.addEventListener('beforeunload', () => flushProjectSave());
    setTimeout(() => { void renderProjectPanels(); }, 300);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { void boot(); });
else void boot();
