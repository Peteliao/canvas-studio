import { state } from './state';
import { toast } from './utils';
import { commit } from './history';
import { flushProjectSave } from './projects';

declare const __APP_BUILD_ID__: string;
const BUILD_ID = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : '';
const UPDATED_FLAG = 'cs_auto_updated';

let pending = false;
let reloading = false;

function idle(): boolean {
    return !state.isTextEditing && !state.interaction;
}

function activateWaitingWorker(): void {
    if (!('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.getRegistration().then(reg => {
        if (reg?.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }).catch(() => { /* ignore */ });
}

async function check(): Promise<void> {
    if (!BUILD_ID || typeof navigator === 'undefined' || !navigator.onLine) return;
    if (typeof location === 'undefined' || location.protocol === 'file:') return;
    try {
        // 只读取同源静态清单，不向任何外部域发起请求；离线失败时静默跳过
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json() as { buildId?: string };
        if (data.buildId && data.buildId !== BUILD_ID && !pending) {
            pending = true;
            activateWaitingWorker();
            toast('检测到新版本，完成当前编辑后将自动更新', 'success');
        }
    } catch { /* 离线或开发环境没有清单时忽略 */ }
}

function reloadIfIdle(): void {
    if (!pending || reloading || !idle()) return;
    reloading = true;
    try { commit(); } catch { /* ignore */ }
    try { flushProjectSave(); } catch { /* ignore */ }
    try { sessionStorage.setItem(UPDATED_FLAG, '1'); } catch { /* ignore */ }
    window.setTimeout(() => location.reload(), 120);
}

export function initUpdateCheck(): void {
    if (!BUILD_ID) return;
    try {
        if (sessionStorage.getItem(UPDATED_FLAG)) {
            sessionStorage.removeItem(UPDATED_FLAG);
            toast('已更新到最新版并同步当前文档', 'success');
        }
    } catch { /* ignore */ }
    window.setInterval(reloadIfIdle, 2000);
    window.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
    window.addEventListener('online', () => void check());
    window.setInterval(() => void check(), 5 * 60 * 1000);
    void check();
}
