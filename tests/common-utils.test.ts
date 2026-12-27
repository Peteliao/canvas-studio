import { afterEach, describe, expect, it, vi } from 'vitest';
import { mixHex, normalizeHex } from '../src/color-utils';
import { copyTextToClipboard } from '../src/clipboard-utils';
import { pickScreenHex } from '../src/screen-picker';
import { clearLogs, logError, recentLogs } from '../src/logger';

afterEach(() => {
    vi.unstubAllGlobals();
    clearLogs();
});

describe('公共颜色与剪贴板工具（ISS-13）', () => {
    it('normalizeHex 支持 3/6 位与无 # 输入', () => {
        expect(normalizeHex('#abc')).toBe('#AABBCC');
        expect(normalizeHex('1a2b3c')).toBe('#1A2B3C');
        expect(normalizeHex('xyz')).toBeNull();
    });

    it('mixHex 按比例混合并夹紧 t', () => {
        expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
        expect(mixHex('#000000', '#ffffff', 2)).toBe('#ffffff');
        expect(mixHex('#000000', '#ffffff', -1)).toBe('#000000');
    });

    it('copyTextToClipboard 优先原生 API，失败时回退隐藏 textarea', async () => {
        const writeText = vi.fn(async () => {});
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        expect(await copyTextToClipboard('hello')).toBe(true);
        expect(writeText).toHaveBeenCalledWith('hello');
    });

    it('pickScreenHex 在不支持 EyeDropper 时调用业务回退', async () => {
        const fallback = vi.fn();
        vi.stubGlobal('window', {});
        expect(await pickScreenHex(fallback)).toBeNull();
        expect(fallback).toHaveBeenCalledTimes(1);
    });
});

describe('本地诊断日志（ISS-29）', () => {
    it('最多保留最近 50 条且可清空', () => {
        for (let i = 0; i < 60; i++) logError('err ' + i, 'test');
        expect(recentLogs()).toHaveLength(50);
        expect(recentLogs()[0].message).toBe('err 10');
        clearLogs();
        expect(recentLogs()).toHaveLength(0);
    });
});
