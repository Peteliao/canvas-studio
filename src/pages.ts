import type { DocumentPage } from './types';
import { state } from './state';
import { $, deepCopy, toast, uid } from './utils';
import { commit } from './history';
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
    const page = pageList().find(item => item.id === state.model.activePageId);
    if (!page) return;
    page.canvas = deepCopy(state.model.canvas); page.elements = deepCopy(state.model.elements); page.guides = deepCopy(state.model.guides || []);
}
function showPage(page: DocumentPage): void {
    state.model.activePageId = page.id;
    state.model.canvas = deepCopy(page.canvas); state.model.elements = deepCopy(page.elements); state.model.guides = deepCopy(page.guides);
    state.selection = []; state.nodeSel = null; state.guideSel = null;
    renderAll(); syncCanvasSize(); updateUI(); renderPageStrip();
}
export function renderPageStrip(): void {
    const strip = $('pageStrip');
    if (!strip) return;
    strip.replaceChildren();
    const pages = pageList();
    pages.forEach(page => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'page-tab' + (page.id === state.model.activePageId ? ' active' : '');
        button.textContent = page.name; button.title = `${page.name} · ${Math.round(page.canvas.w)} × ${Math.round(page.canvas.h)}`;
        button.dataset.act = 'pageOp'; button.dataset.arg = `select:${page.id}`; strip.append(button);
    });
    const add = document.createElement('button'); add.type='button'; add.className='page-add'; add.textContent='+'; add.title='新建页面'; add.dataset.act='pageOp'; add.dataset.arg='new'; strip.append(add);
    const duplicate = document.createElement('button'); duplicate.type='button'; duplicate.className='text-btn page-action'; duplicate.textContent='复制页面'; duplicate.dataset.act='pageOp'; duplicate.dataset.arg='duplicate'; strip.append(duplicate);
    const rename = document.createElement('button'); rename.type='button'; rename.className='text-btn page-action'; rename.textContent='重命名'; rename.dataset.act='pageOp'; rename.dataset.arg='rename'; strip.append(rename);
    const remove = document.createElement('button'); remove.type='button'; remove.className='text-btn page-action'; remove.textContent='删除页面'; remove.disabled=pages.length<=1; remove.dataset.act='pageOp'; remove.dataset.arg='delete'; strip.append(remove);
}
export function pageOperation(raw: string): void {
    const [op,id] = raw.split(':'); const pages=pageList(); const active=pages.find(p=>p.id===state.model.activePageId)!;
    if (op==='select') {
        const target=pages.find(p=>p.id===id); if (!target||target.id===active.id)return;
        saveActivePage(); commit(); showPage(target); commit(); return;
    }
    saveActivePage();
    if (op==='new') {
        const p:DocumentPage={id:uid('page'),name:`页面 ${pages.length+1}`,canvas:deepCopy(active.canvas),elements:[],guides:[]};
        pages.push(p); showPage(p);
    } else if (op==='duplicate') {
        const copy=deepCopy(active), idMap=new Map(copy.elements.map(el=>[el.id,uid('el')])), groupMap=new Map<string,string>(), linkMap=new Map<string,string>();
        copy.id=uid('page'); copy.name=`${active.name} 副本`;
        copy.elements.forEach(el=>{el.id=idMap.get(el.id)!; if(el.clipId)el.clipId=idMap.get(el.clipId)||null; if(el.groupId){if(!groupMap.has(el.groupId))groupMap.set(el.groupId,uid('grp'));el.groupId=groupMap.get(el.groupId)!;} if(el.linkId){if(!linkMap.has(el.linkId))linkMap.set(el.linkId,uid('link'));el.linkId=linkMap.get(el.linkId)!;}});
        pages.splice(pages.indexOf(active)+1,0,copy); showPage(copy);
    } else if (op==='rename') {
        const name=window.prompt('页面名称',active.name)?.trim(); if(!name)return; active.name=name.slice(0,80); renderPageStrip();
    } else if (op==='delete') {
        if(pages.length<=1){toast('文档至少保留一个页面','error');return;}
        const index=pages.indexOf(active); pages.splice(index,1); showPage(pages[Math.max(0,index-1)]);
    }
    commit();
}
