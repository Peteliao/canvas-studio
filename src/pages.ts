import type { DocumentPage } from './types';
import { state } from './state';
import { $, appConfirm, appPrompt, deepCopy, toast, uid } from './utils';
import { commit } from './history';
import { rekeyLightClones } from './model';
import { mergeSharedIntoActive, syncSharedFromActive } from './page-model';
import { renderAll, syncCanvasSize } from './render';
import { updateUI } from './panel';

function pageList(): DocumentPage[] {
    if (!state.model.pages?.length) {
        const id = uid('page');
        state.model.pages = [{ id, name: '页面 1', canvas: deepCopy(state.model.canvas), elements: deepCopy(state.model.elements), guides: deepCopy(state.model.guides || []) }];
        state.model.activePageId = id;
    }
    return state.model.pages;
}
function saveActivePage(): void {
    pageList();
    syncSharedFromActive(state.model);
}
function showPage(page: DocumentPage): void {
    closePageMenu();
    state.model.activePageId = page.id;
    state.model.canvas = deepCopy(page.canvas); state.model.elements = deepCopy(page.elements); state.model.guides = deepCopy(page.guides);
    mergeSharedIntoActive(state.model);
    state.selection = []; state.nodeSel = null; state.guideSel = null;
    renderAll(); syncCanvasSize(); updateUI(); renderPageStrip();
    // 切页后重算该页绑定轮廓逆光，确保他页离线修改/缩放后轮廓贴合
    void import('./lighting').then(m => { if (state.model.activePageId === page.id) m.syncBoundRimLights(); });
}

/** 同步切换到指定页面（供文字清单跨页定位等非提示框场景调用），返回是否成功 */
export function switchPageById(pageId: string): boolean {
    const pages = pageList();
    const target = pages.find(p => p.id === pageId);
    if (!target) return false;
    const active = pages.find(p => p.id === state.model.activePageId);
    if (!active || target.id === active.id) return true;
    saveActivePage(); commit(); showPage(target); commit();
    return true;
}
let pageMenuEl: HTMLElement | null = null;
let pageTriggerEl: HTMLButtonElement | null = null;
let pageActionsEl: HTMLElement | null = null;
let pageMenuBound = false;

export function closePageMenu(): void {
    if (pageMenuEl) pageMenuEl.hidden = true;
    if (pageTriggerEl) pageTriggerEl.setAttribute('aria-expanded', 'false');
}

export function togglePageMenu(force?: boolean): void {
    if (!pageMenuEl || !pageTriggerEl) return;
    const open = force === undefined ? pageMenuEl.hidden : force;
    pageMenuEl.hidden = !open;
    pageTriggerEl.setAttribute('aria-expanded', String(open));
}

function initPageMenu(strip: HTMLElement): void {
    if (pageMenuEl) return;
    const wrap = document.createElement('div');
    wrap.id = 'pageMenuWrap';
    wrap.className = 'page-menu-wrap';
    const trigger = document.createElement('button');
    trigger.id = 'pageDropdownBtn';
    trigger.type = 'button';
    trigger.className = 'page-dropdown-btn';
    trigger.dataset.act = 'pageMenuToggle';
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div');
    menu.id = 'pageMenu';
    menu.className = 'page-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    wrap.append(trigger, menu);
    const actions = document.createElement('div');
    actions.className = 'page-strip-actions';
    strip.replaceChildren(wrap, actions);
    pageMenuEl = menu; pageTriggerEl = trigger as HTMLButtonElement; pageActionsEl = actions;
    if (!pageMenuBound) {
        pageMenuBound = true;
        document.addEventListener('pointerdown', e => {
            if (pageMenuEl && !pageMenuEl.hidden && !wrap.contains(e.target as Node)) closePageMenu();
        });
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && pageMenuEl && !pageMenuEl.hidden) { closePageMenu(); e.stopPropagation(); }
        });
    }
}

export function renderPageStrip(): void {
    const strip = $('pageStrip');
    if (!strip) return;
    initPageMenu(strip);
    const trigger = pageTriggerEl!, menu = pageMenuEl!, actions = pageActionsEl!;
    const pages = pageList();
    const active = pages.find(p => p.id === state.model.activePageId) || pages[0];
    trigger.textContent = `${active.name} · 共 ${pages.length} 页`;
    const arrow = document.createElement('span');
    arrow.className = 'page-caret';
    arrow.textContent = '▾';
    trigger.append(arrow);
    trigger.title = `切换页面（当前第 ${pages.indexOf(active) + 1} / ${pages.length} 页）`;
    menu.replaceChildren();
    pages.forEach((page, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'page-menu-item' + (page.id === active.id ? ' active' : '');
        button.setAttribute('role', 'menuitem');
        if (page.id === active.id) button.setAttribute('aria-current', 'true');
        button.title = `${page.name} · ${Math.round(page.canvas.w)} × ${Math.round(page.canvas.h)}`;
        const name = document.createElement('span');
        name.textContent = `${index + 1}. ${page.name}`;
        const size = document.createElement('span');
        size.className = 'page-menu-size';
        size.textContent = `${Math.round(page.canvas.w)}×${Math.round(page.canvas.h)}`;
        button.append(name, size);
        button.dataset.act = 'pageOp';
        button.dataset.arg = `select:${page.id}`;
        menu.append(button);
    });
    actions.replaceChildren();
    const add = document.createElement('button'); add.type='button'; add.className='page-add'; add.textContent='+'; add.title='新建页面'; add.dataset.act='pageOp'; add.dataset.arg='new'; actions.append(add);
    const duplicate = document.createElement('button'); duplicate.type='button'; duplicate.className='text-btn page-action'; duplicate.textContent='复制页面'; duplicate.dataset.act='pageOp'; duplicate.dataset.arg='duplicate'; actions.append(duplicate);
    const rename = document.createElement('button'); rename.type='button'; rename.className='text-btn page-action'; rename.textContent='重命名'; rename.dataset.act='pageOp'; rename.dataset.arg='rename'; actions.append(rename);
    const remove = document.createElement('button'); remove.type='button'; remove.className='text-btn page-action'; remove.textContent='删除页面'; remove.disabled=pages.length<=1; remove.dataset.act='pageOp'; remove.dataset.arg='delete'; actions.append(remove);
    const sep = document.createElement('span'); sep.className = 'page-io-sep'; actions.append(sep);
    const ioButton = (act: string, icon: string, label: string, title: string, extra = ''): HTMLButtonElement => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'text-btn page-action page-io-action' + extra;
        b.dataset.act = act; b.title = title;
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'ic');
        const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
        use.setAttribute('href', '#' + icon);
        svg.appendChild(use);
        const text = document.createElement('span');
        text.textContent = label;
        b.append(svg, text);
        return b;
    };
    actions.append(ioButton('addImage', 'i-upload', '导入', '导入图片（PNG / JPEG / WebP / GIF / SVG / PSD / PSB）'));
    actions.append(ioButton('showExportModal', 'i-download', '导出', '导出图片（PNG / JPEG / WebP / SVG / PDF）', ' page-io-export'));
}
export async function pageOperation(raw: string): Promise<void> {
    closePageMenu();
    const [op,id] = raw.split(':'); const pages=pageList(); const active=pages.find(p=>p.id===state.model.activePageId)!;
    if (op==='select') {
        const target=pages.find(p=>p.id===id); if (!target||target.id===active.id)return;
        saveActivePage(); commit(); showPage(target); commit(); return;
    }
    if (op==='rename') {
        const activeId = active.id;
        const name=await appPrompt('页面名称',active.name,{ title: '重命名页面' });
        if(!name)return;
        const current=pageList().find(p=>p.id===activeId); if(!current)return;
        saveActivePage();
        current.name=name.slice(0,80); renderPageStrip(); commit(); return;
    }
    if (op==='delete') {
        if(pages.length<=1){toast('文档至少保留一个页面','error');return;}
        const activeId = active.id;
        const ok = await appConfirm(`确定要删除「${active.name}」吗？该页面上的所有内容将被移除。`, { title: '删除页面' });
        if (!ok) return;
        const currentList = pageList();
        const current = currentList.find(p=>p.id===activeId); if(!current || currentList.length<=1)return;
        saveActivePage();
        const index=currentList.indexOf(current); currentList.splice(index,1); showPage(currentList[Math.max(0,index-1)]);
        commit(); return;
    }
    saveActivePage();
    if (op==='new') {
        const p:DocumentPage={id:uid('page'),name:`页面 ${pages.length+1}`,canvas:deepCopy(active.canvas),elements:[],guides:[]};
        pages.push(p); showPage(p);
    } else if (op==='duplicate') {
        const copy=deepCopy(active), idMap=new Map(copy.elements.map(el=>[el.id,uid('el')])), groupMap=new Map<string,string>(), linkMap=new Map<string,string>();
        copy.id=uid('page'); copy.name=`${active.name} 副本`;
        copy.elements.forEach(el=>{el.id=idMap.get(el.id)!; if(el.clipId)el.clipId=idMap.get(el.clipId)||null; if(el.groupId){if(!groupMap.has(el.groupId))groupMap.set(el.groupId,uid('grp'));el.groupId=groupMap.get(el.groupId)!;} if(el.linkId){if(!linkMap.has(el.linkId))linkMap.set(el.linkId,uid('link'));el.linkId=linkMap.get(el.linkId)!;}});
        // 光组 ID 与 bindId 必须独立于原页，否则两页光照参数与绑定轮廓互串
        rekeyLightClones(copy.elements, active.elements, idMap);
        pages.splice(pages.indexOf(active)+1,0,copy); showPage(copy);
    }
    commit();
}
