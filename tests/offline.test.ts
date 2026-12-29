import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('离线优先：Service Worker 与缓存清单', () => {
    it('预缓存排除字体与 ag-psd 懒加载 chunk，并包含模板缩略图', () => {
        const cfg = read('../vite.config.ts');
        expect(cfg).toContain("fileName: 'sw.js'");
        expect(cfg).toContain("'./', './index.html', './app.html', './version.json', './manifest.webmanifest'");
        expect(cfg).toContain("'./screenshot-editor.webp'");
        expect(cfg).toContain('...landingImgs');
        expect(cfg).toContain('woff2?|ttf|otf');
        expect(cfg).toContain('ag-psd-');
        expect(cfg).toContain("...thumbs");
        expect(cfg).toContain("return 'ag-psd';");
        expect(cfg).toContain("fileName: 'manifest.webmanifest'");
    });

    it('导航网络优先并离线回退，编辑器回退 app.html、官网回退 index.html，模板大图独立缓存且设有数量上限', () => {
        const cfg = read('../vite.config.ts');
        expect(cfg).toContain("if (request.mode === 'navigate')");
        expect(cfg).toContain("pathname.endsWith('/app.html') ? './app.html' : './index.html'");
        expect(cfg).toContain('networkFirst(request, fallback)');
        expect(cfg).toContain("url.pathname.endsWith('/version.json')");
        expect(cfg).toContain('const cached = await caches.match(request, { ignoreVary: true });');
        expect(cfg).toContain('POSTER_CACHE_MAX = 60');
        expect(cfg).toContain('trimCache(POSTER_CACHE, POSTER_CACHE_MAX)');
        expect(cfg).toContain("url.pathname.includes('/templates/poster/')");
        expect(cfg).toContain("event.data.type === 'SKIP_WAITING'");
        expect(cfg).not.toContain('.then(() => self.skipWaiting())');
        expect(cfg).toContain('await self.clients.claim()');
    });

    it('生产环境注册 SW 不自动 SKIP_WAITING，仅在用户点击立即更新时接管并刷新', () => {
        const main = read('../src/main.ts');
        expect(main).toContain("if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;");
        expect(main).toContain("navigator.serviceWorker.register('./sw.js')");
        expect(main).not.toContain('SKIP_WAITING');
        const check = read('../src/update.ts');
        expect(check).toContain('function warmWaitingWorker(): void');
        expect(check).toContain('reg?.update()');
        expect(check).toContain("controllerchange");
        expect(check).toContain("reg.waiting.postMessage({ type: 'SKIP_WAITING' })");
        expect(check).not.toContain('window.setInterval(() => void reloadIfIdle');
    });

    it('编辑器页面声明 manifest', () => {
        expect(read('../app.html')).toContain('<link rel="manifest" href="./manifest.webmanifest"/>');
    });

    it('模板转换 iframe 带允许同源与脚本的沙箱属性', () => {
        const conv = read('../src/template-convert.ts');
        expect(conv).toContain("iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts')");
    });
});
