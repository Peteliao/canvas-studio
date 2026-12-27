/* 异步任务忙状态：供更新检测与并发保护判断，零 DOM 依赖 */
let busyCount = 0;

export function isBusy(): boolean {
    return busyCount > 0;
}

export async function runBusy<T>(task: () => Promise<T>): Promise<T> {
    busyCount++;
    try { return await task(); }
    finally { busyCount--; }
}
