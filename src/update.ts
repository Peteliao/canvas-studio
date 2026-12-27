import { state } from './state';
import { $, toast, visibleModalId } from './utils';
import { commit, flushAssets } from './history';
import { flushProjectSave } from './projects';
import { isBusy } from './busy';
import { canApplyUpdate } from './update-core';

declare const __APP_BUILD_ID__: string;
const BUILD_ID = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : '';
const UPDATED_FLAG = 'cs_auto_updated';

let pending = false;
let dismissed = false;
let applying = false;

function showBanner(): void {
    if (dismissed) return;
    $('updateBanner').style.display = 'flex';
}

/** 预下载新 SW 使其进入 waiting 待命，但不发送 SKIP_WAITING，避免旧页面与新 SW 混跑 */
function warmWaitingWorker(): void {
    if (!('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.getRegistration()
        .then(reg => reg?.update())
        .catch(() => { /* ignore */ });
}

async function check(): Promise<void> {
    if (!BUILD_ID || typeof navigator === 'undefined' || !navigator.onLine) return;
    if (typeof location === 'undefined' || location.protocol === 'file:') return;
    try {
        // 只读取同源静态清单，不向任何外部域发起请求；离线失败时静默跳过
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json() as { buildId?: string };
        if (data.buildId && data.buildId !== BUILD_ID) {
            if (!pending) { pending = true; warmWaitingWorker(); }
            showBanner();
        }
    } catch { /* 离线或开发环境没有清单时忽略 */ }
}

export function dismissUpdate(): void {
    dismissed = true;
    $('updateBanner').style.display = 'none';
}

/** 用户主动点击「立即更新」：落盘完成后激活等待中的 SW 并刷新，不做后台静默刷新 */
export async function applyUpdate(): Promise<void> {
    if (applying) return;
    const modalOpen = !!visibleModalId();
    if (!canApplyUpdate({
        isTextEditing: state.isTextEditing,
        hasInteraction: !!state.interaction,
        hasPen: !!state.pen,
        mirrorPending: state.mirrorPending,
        busy: isBusy(),
        modalOpen
    })) {
        toast(modalOpen ? '请先关闭当前打开的弹窗，再点击立即更新' : '请先完成当前编辑或导出任务，再点击更新', 'error');
        return;
    }
    applying = true;
    try {
        try { commit(); } catch { /* ignore */ }
        try { await flushAssets(); } catch { /* ignore */ }
        await flushProjectSave();
        try { sessionStorage.setItem(UPDATED_FLAG, '1'); } catch { /* ignore */ }

        let reloaded = false;
        const reload = (): void => {
            if (reloaded) return;
            reloaded = true;
            location.reload();
        };
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.addEventListener('controllerchange', () => reload(), { once: true });
            try {
                const reg = await navigator.serviceWorker.getRegistration();
                if (reg?.waiting) {
                    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                } else {
                    // 没有等待中的 SW（如仅重新发布静态文件），直接刷新拉取新首页与新哈希资源
                    window.setTimeout(reload, 120);
                }
            } catch {
                window.setTimeout(reload, 120);
            }
        } else {
            window.setTimeout(reload, 120);
        }
        // 兜底超时，避免 controllerchange 异常延迟时用户卡在旧页
        window.setTimeout(reload, 2500);
    } finally {
        applying = false;
    }
}

export function initUpdateCheck(): void {
    if (!BUILD_ID) return;
    try {
        if (sessionStorage.getItem(UPDATED_FLAG)) {
            sessionStorage.removeItem(UPDATED_FLAG);
            toast('已更新到最新版并同步当前文档', 'success');
        }
    } catch { /* ignore */ }
    window.addEventListener('visibilitychange', () => { if (!document.hidden && !dismissed) void check(); });
    window.addEventListener('online', () => void check());
    window.setInterval(() => void check(), 5 * 60 * 1000);
    void check();
}
