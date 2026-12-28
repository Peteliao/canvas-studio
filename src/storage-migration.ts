/* 旧版 localStorage 项目存档 → IndexedDB 无损迁移 */
import { AUTOSAVE_ID, DB_AUTOSAVE, LEGACY_KEY, STORAGE_KEY } from './constants';
import { dbAvailable, storeGet, storePutResult } from './db';
import { validateProject } from './model';

export interface LocalMigrationResult {
    migrated: boolean;
    removed: boolean;
    bytes: number;
    keys: string[];
    error?: unknown;
}

/** 除已知键外，识别可能残留的大体积项目 JSON 键，避免遗漏旧作品 */
const PROJECT_KEY_RE = /(?:autosave|project|canvas_studio|canvas-)/i;

export function isProjectPayload(raw: string): boolean {
    try {
        const o = JSON.parse(raw) as unknown;
        if (!o || typeof o !== 'object') return false;
        const rec = o as Record<string, unknown>;
        return Array.isArray(rec.elements) && !!rec.canvas;
    } catch { return false; }
}

function candidates(): string[] {
    const out: string[] = [];
    const read = (key: string): string => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
    if (read(STORAGE_KEY)) out.push(STORAGE_KEY);
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || key === LEGACY_KEY || key === STORAGE_KEY || out.includes(key)) continue;
            // 已知轻量偏好键不参与迁移；仅处理可疑的大体积项目键
            if (PROJECT_KEY_RE.test(key) && read(key).length > 4096) out.push(key);
        }
    } catch { /* 隐私模式不可访问 */ }
    return out;
}

/**
 * 启动时迁移 localStorage 中已有旧项目到 IndexedDB：
 * 1. 先校验旧数据可被项目解析器读取；
 * 2. 写入 DB_AUTOSAVE 并回读确认字节级一致；
 * 3. 只有确认成功后才移除 localStorage 老键，任何失败都保留原键，防止丢失已有作品。
 */
export async function migrateLocalStorageToIndexedDB(): Promise<LocalMigrationResult> {
    const result: LocalMigrationResult = { migrated: false, removed: false, bytes: 0, keys: [] };
    if (!dbAvailable) return result;
    for (const key of candidates()) {
        let raw: string | null = null;
        try { raw = localStorage.getItem(key); } catch { continue; }
        if (!raw || raw.length < 8 || !isProjectPayload(raw)) continue;
        try { validateProject(JSON.parse(raw)); }
        catch {
            result.error = new Error(`localStorage 键「${key}」不是可识别的当前版本项目，已保留原数据`);
            continue;
        }
        const put = await storePutResult(DB_AUTOSAVE, { id: AUTOSAVE_ID, data: raw, updated: Date.now() });
        if (!put.ok) { result.error = put.error; break; }
        const check = await storeGet<{ id: string; data: string }>(DB_AUTOSAVE, AUTOSAVE_ID);
        if (!check || check.data !== raw) {
            result.error = new Error(`localStorage 键「${key}」迁移校验失败，已保留原数据`);
            break;
        }
        result.migrated = true;
        result.bytes += raw.length * 2;
        result.keys.push(key);
        try { localStorage.removeItem(key); result.removed = true; }
        catch { /* 清理失败但数据已安全落盘，下次启动会重试 */ }
    }
    return result;
}
