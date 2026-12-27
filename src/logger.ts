/* 本地轻量诊断日志：仅驻留内存，不发起任何外部请求，零 DOM 依赖 */

export interface LogEntry {
    at: number;
    level: 'error' | 'warn';
    message: string;
    source?: string;
}

const MAX_ENTRIES = 50;
const entries: LogEntry[] = [];

export function logError(message: string, source?: string, level: 'error' | 'warn' = 'error'): void {
    const text = String(message || '未知错误').slice(0, 500);
    entries.push({ at: Date.now(), level, message: text, source });
    if (entries.length > MAX_ENTRIES) entries.shift();
}

export function recentLogs(): readonly LogEntry[] {
    return entries.slice();
}

export function clearLogs(): void {
    entries.length = 0;
}

/** 捕获全局未处理异常与 Promise 拒绝，记录内存诊断日志并调用友好提示回调 */
export function initGlobalErrorLogging(notify?: (message: string) => void): void {
    window.addEventListener('error', event => {
        const message = event.message || '脚本执行出错';
        logError(message, event.filename || undefined);
        notify?.('发生意外错误，已记录到本地诊断日志；建议先导出项目备份');
    });
    window.addEventListener('unhandledrejection', event => {
        const reason = event.reason as { message?: string } | string | undefined;
        const message = typeof reason === 'string' ? reason : (reason?.message || '异步操作失败');
        logError(message, 'unhandledrejection');
        notify?.('异步操作失败，已记录到本地诊断日志');
    });
}
