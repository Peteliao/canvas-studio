import { TYPE_LABELS } from './constants';
import { state } from './state';
import { $, $opt, setIcon, toast } from './utils';
import { getEl, selectedEls } from './model';
import { saveSettings } from './db';
import { finishPen, renderPenDraft } from './interaction';
import { bucketColorLabel, hideBucketHover, syncBucketSwatch } from './bucket';
import { updateGrid, drawRulers } from './grid';
import { drawGuides } from './guides';
import { drawMeasure } from './measure';
import { renderLayerList } from './layerlist';
import { renderProjectPanels } from './projects';
import { renderComponentLibrary } from './components';
import { syncRailGroupForTool } from './rail';
import { syncSelectionTools, exitIsolation } from './selectiontools';
import { scheduleAlignHighlight } from './alignguide';
import { drawTransparencyGuides } from './transparency';
import { releaseEyedropper, warmEyedropper } from './eyedropper';
import { finishTextEdit } from './richtext';
import type { TabName, ToolName } from './types';

export function setTool(name: ToolName): void {
    if (name !== 'pen' && state.pen) finishPen(false, true);
    if (name !== 'pen') renderPenDraft();
    state.tool = name;
    if (name !== 'select' && state.transformMode) {
        state.transformMode = false;
        document.querySelectorAll('.canvas-element.transform-mode').forEach(n => n.classList.remove('transform-mode'));
    }
    ['railSelect', 'railPan', 'railMove', 'railText', 'railLineGroup', 'railBucket', 'railTransparency', 'railEyedropper'].forEach(id => { const n = $opt(id); if (n) n.classList.remove('active'); });
    const railId = name === 'pan' ? 'railPan' : name === 'move' ? 'railMove' : (name === 'text' || name === 'paragraphText') ? 'railText'
        : name === 'pen' ? 'railLineGroup' : name === 'bucket' ? 'railBucket'
        : name === 'transparency' ? 'railTransparency' : name === 'eyedropper' ? 'railEyedropper' : 'railSelect';
    const btn = $opt(railId);
    if (btn) btn.classList.add('active');
    syncRailGroupForTool(name);
    $('viewport').classList.toggle('tool-pan', name === 'pan');
    $('viewport').classList.toggle('tool-move', name === 'move');
    $('viewport').classList.toggle('tool-text', name === 'text' || name === 'paragraphText');
    $('viewport').classList.toggle('tool-pen', name === 'pen');
    $('viewport').classList.toggle('tool-bucket', name === 'bucket');
    $('viewport').classList.toggle('tool-transparency', name === 'transparency');
    $('viewport').classList.toggle('tool-eyedropper', name === 'eyedropper');
    if (name !== 'eyedropper') releaseEyedropper();
    drawTransparencyGuides();
    syncBucketSwatch();
    if (name !== 'bucket') hideBucketHover();
    if (name === 'move') {
        toast('移动工具：拖动物件移动，空白处拖拽框选；Alt+拖动复制一份；右键为上下文菜单，Esc 退出', 'success');
    } else if (name === 'pen') {
        toast('钢笔：单击加角点，拖拽出曲线；Alt+点击锚点或 Alt+落新点可让下一段变直线；Enter 完成', 'success');
    } else if (name === 'paragraphText') {
        toast('段落文本：按住左键拖出文本框，输入或粘贴内容后按框宽自动换行', 'success');
    } else if (name === 'bucket') {
        toast('颜料桶：填充 ' + bucketColorLabel('fill') + ' · 描边 ' + bucketColorLabel('stroke')
            + '；点内部改填充、点边缘改描边，Shift 强制描边，Alt+点击吸色', 'success');
    } else if (name === 'transparency') {
        toast('透明工具：在物件上拖拽即可创建由实到透的渐变；拖动导线端点调整位置，方形手柄旋转', 'success');
    } else if (name === 'eyedropper') {
        warmEyedropper();
        toast('吸管：画布内外任意位置都能取色；滚轮缩放、空格平移精确定位，悬停显示放大镜，点击吸取颜色，Esc 退出', 'success');
    }
    syncSelectionTools();
    drawMeasure();
}

export function toggleInspector(): void {
    state.settings.inspectorVisible = !state.settings.inspectorVisible;
    $('inspector').classList.toggle('collapsed', !state.settings.inspectorVisible);
    saveSettings();
    requestAnimationFrame(() => onViewChanged());
}

export function applyPreviewMode(): void {
    const on = state.preview;
    document.body.classList.toggle('preview-mode', on);
    const btn = $opt('btnPreview');
    if (btn) {
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
        setIcon(btn, on ? 'eye-off' : 'eye');
    }
}

export function togglePreview(): void {
    state.preview = !state.preview;
    if (state.preview) {
        if (state.isTextEditing) finishTextEdit();
        exitIsolation(true);
    }
    applyPreviewMode();
    toast(state.preview ? '预览模式：已隐藏编辑辅助，按 Esc 或再次点击退出' : '已退出预览模式', 'success');
}

export function switchTab(name: TabName): void {
    state.activeTab = name;
    state.settings.activeTab = name; saveSettings();
    document.querySelectorAll<HTMLElement>('.inspector-tabs .tab').forEach(t => {
        const on = t.dataset.tab === name;
        t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll<HTMLElement>('.tab-panel').forEach(p => p.classList.toggle('active', p.dataset.panel === name));
    if (name === 'layers') renderLayerList();
    if (name === 'assets') renderComponentLibrary();
    if (name === 'projects') renderProjectPanels();
}

export function toggleCard(id: string): void { const c = $opt(id); if (c) c.classList.toggle('collapsed'); }

export function syncInspectorFold(): void {
    const v = !!state.settings.inspectorFolded;
    $('inspector').classList.toggle('folded', v);
    const f = $opt('btnInspectorFold');
    if (f) {
        f.classList.toggle('folded', v);
        f.setAttribute('aria-expanded', String(!v));
        f.title = v ? '展开面板' : '收起面板';
    }
}

export function setInspectorFolded(v: boolean): void {
    state.settings.inspectorFolded = v;
    saveSettings();
    syncInspectorFold();
}

export function closeAllMenus(except?: Element | null): void {
    document.querySelectorAll('.menu.open').forEach(m => { if (m !== except) m.classList.remove('open'); });
}

export function bindMenus(): void {
    document.querySelectorAll<HTMLElement>('.menu-trigger').forEach(t => {
        t.addEventListener('click', e => {
            e.stopPropagation();
            const m = t.closest('.menu')!;
            const open = m.classList.contains('open');
            closeAllMenus(); m.classList.toggle('open', !open);
        });
    });
    document.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('.menu')) closeAllMenus(); });
    document.querySelectorAll('.menu-pop').forEach(p => p.addEventListener('click', () => closeAllMenus()));
}

/* -------------------- 状态栏 / 视图变化 -------------------- */
export function refreshStudioUI(): void {
    const n = state.model.elements.length;
    const s = state.selection.length;
    const count = $opt('statusCount'); if (count) count.textContent = n + ' 个元素';
    const selStatus = $opt('statusSelection'); if (selStatus) selStatus.textContent = s ? `已选中 ${s} 个` : (state.guideSel ? '已选中辅助线' : '未选中');
    const proj = $opt('statusProject'); if (proj) proj.textContent = state.projectName || '未命名设计';
    const projName = $opt('projectName'); if (projName) projName.textContent = state.projectName || '未命名设计';
    const badge = $opt('layerCountBadge'); if (badge) badge.textContent = String(n);
    const hint = $opt('selTypeHint');
    if (hint) {
        const el = s === 1 ? getEl(state.selection[0]) : null;
        hint.textContent = el ? (TYPE_LABELS[el.type] || '') : '';
    }
    const ungroup = $opt<HTMLButtonElement>('btnUngroup');
    if (ungroup) {
        const grouped = selectedEls().some(e => !!e.groupId);
        ungroup.disabled = !grouped;
    }
    if (state.activeTab === 'layers') renderLayerList();
    drawGuides();
    drawMeasure();
}

export function refreshStudioPanels(): void {
    renderLayerList();
    drawGuides();
    drawMeasure();
    refreshStudioUI();
}

export function onViewChanged(): void {
    updateGrid();
    drawRulers();
    drawGuides();
    drawMeasure();
    drawTransparencyGuides();
    const zoom = $opt('statusZoom'); if (zoom) zoom.textContent = Math.round(state.zoom * 100) + '%';
    scheduleAlignHighlight();
}