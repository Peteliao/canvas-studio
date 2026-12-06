import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('离线优先：Service Worker 与缓存清单', () => {
    it('构建时预缓存首页、版本清单与全部静态资源', () => {
        const cfg = read('../vite.config.ts');
        expect(cfg).toContain("fileName: 'sw.js'");
        expect(cfg).toContain("'./', './index.html', './version.json', './manifest.webmanifest'");
        expect(cfg).toContain('...files.map(f => `./${f}`)');
        expect(cfg).toContain("fileName: 'manifest.webmanifest'");
    });

    it('导航网络优先并离线回退首页，哈希资源缓存优先', () => {
        const cfg = read('../vite.config.ts');
        expect(cfg).toContain("if (request.mode === 'navigate')");
        expect(cfg).toContain("networkFirst(request, './index.html')");
        expect(cfg).toContain("url.pathname.endsWith('/version.json')");
        expect(cfg).toContain('const cached = await caches.match(request, { ignoreVary: true });');
        expect(cfg).toContain('.then(() => self.skipWaiting())');
        expect(cfg).toContain("event.data.type === 'SKIP_WAITING'");
        expect(cfg).toContain('await self.clients.claim()');
    });

    it('生产环境注册 SW，新版本触发等待 Worker 激活', () => {
        const main = read('../src/main.ts');
        expect(main).toContain("if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;");
        expect(main).toContain("navigator.serviceWorker.register('./sw.js')");
        expect(main).toContain("reg.waiting.postMessage({ type: 'SKIP_WAITING' })");
        const check = read('../src/update.ts');
        expect(check).toContain('function activateWaitingWorker(): void');
        expect(check).toContain('activateWaitingWorker();');
    });

    it('首页声明 manifest', () => {
        expect(read('../index.html')).toContain('<link rel="manifest" href="./manifest.webmanifest"/>');
    });
});
