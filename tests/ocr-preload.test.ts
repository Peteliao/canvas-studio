import { describe, expect, it } from 'vitest';
import { installFakeDom } from './fake-dom';

installFakeDom();
const { preloadDefaultOcrModels } = await import('../src/ocr');

describe('OCR 后台预下载环境守卫', () => {
    it('模拟 CI 的 Node 20（window 存在但 navigator 未定义）时安全返回', () => {
        const g = globalThis as { navigator?: unknown };
        const desc = Object.getOwnPropertyDescriptor(g, 'navigator');
        delete g.navigator;
        try {
            expect(typeof window).toBe('object');
            expect(typeof navigator).toBe('undefined');
            expect(() => preloadDefaultOcrModels()).not.toThrow();
        } finally {
            if (desc) Object.defineProperty(g, 'navigator', desc);
        }
    });
});
