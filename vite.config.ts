import { defineConfig } from 'vite';

// 每次构建生成新的 buildId，用于同源 version.json 与离线缓存版本检测
const buildId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const CACHE_PREFIX = 'canvas-studio-';

function manifestSource(svgIcon: string, pngIcon: string): string {
    return JSON.stringify({
        name: 'Canvas Studio — 离线设计编辑器',
        short_name: 'Canvas Studio',
        description: '首次联网打开后即可离线使用的单页画布编辑器',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#4f6bff',
        icons: [
            { src: `./${svgIcon}`, sizes: 'any', type: 'image/svg+xml' },
            { src: `./${pngIcon}`, sizes: '180x180', type: 'image/png' }
        ]
    }, null, 2);
}

function serviceWorkerSource(cacheName: string, precache: string[]): string {
    return `/* 构建时生成：首次联网打开后缓存应用外壳与全部静态资源，离线可直接打开 */
const CACHE_PREFIX = 'canvas-studio-';
const CACHE_NAME = ${JSON.stringify(cacheName)};
const PRECACHE = ${JSON.stringify(precache, null, 2)};

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache =>
            Promise.all(PRECACHE.map(url => cache.add(url).catch(() => undefined)))
        ).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        const stale = keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).sort();
        // 保留上一版缓存，避免旧页面在更新瞬间懒加载资源失败
        await Promise.all(stale.slice(0, -1).map(k => caches.delete(k)));
        await self.clients.claim();
    })());
});

self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function networkFirst(request, fallbackUrl) {
    try {
        const response = await fetch(request);
        if (response.ok) {
            const cache = await caches.open(CACHE_NAME);
            void cache.put(fallbackUrl, response.clone());
        }
        return response;
    } catch {
        // 预缓存请求没有 Origin 头，而带 crossorigin 的脚本/样式请求有，需忽略 Vary 才能命中
        return (await caches.match(fallbackUrl, { ignoreVary: true })) || Response.error();
    }
}

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    // 页面导航：始终先取网络（保证新版本能加载），离线时回退到缓存的首页
    if (request.mode === 'navigate') {
        event.respondWith(networkFirst(request, './index.html'));
        return;
    }
    // 版本清单必须走网络，否则永远检测不到新版本；离线时用缓存副本
    if (url.pathname.endsWith('/version.json')) {
        event.respondWith(networkFirst(request, './version.json'));
        return;
    }
    // 哈希资源与字体：缓存优先，未缓存时请求并写入缓存
    event.respondWith((async () => {
        const cached = await caches.match(request, { ignoreVary: true });
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok && response.type === 'basic') {
            const cache = await caches.open(CACHE_NAME);
            void cache.put(request, response.clone());
        }
        return response;
    })());
});
`;
}

export default defineConfig({
    base: './',
    define: {
        __APP_BUILD_ID__: JSON.stringify(buildId)
    },
    plugins: [{
        name: 'offline-app-shell',
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                if (req.url?.split('?')[0] === '/manifest.webmanifest') {
                    res.statusCode = 200;
                    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
                    res.end(manifestSource('favicon.svg', 'apple-touch-icon.png'));
                    return;
                }
                next();
            });
        },
        generateBundle(_options, bundle) {
            this.emitFile({
                type: 'asset',
                fileName: 'version.json',
                source: JSON.stringify({ buildId })
            });
            const files = Object.keys(bundle).filter(
                f => f !== 'sw.js' && f !== 'manifest.webmanifest' && f !== 'version.json'
            );
            const svgIcon = files.find(f => /^assets\/favicon-.*\.svg$/.test(f)) || 'favicon.svg';
            const pngIcon = files.find(f => /^assets\/apple-touch-icon-.*\.png$/.test(f)) || 'apple-touch-icon.png';
            this.emitFile({
                type: 'asset',
                fileName: 'manifest.webmanifest',
                source: manifestSource(svgIcon, pngIcon)
            });
            const precache = [...new Set([
                './', './index.html', './version.json', './manifest.webmanifest',
                ...files.map(f => `./${f}`)
            ])];
            this.emitFile({
                type: 'asset',
                fileName: 'sw.js',
                source: serviceWorkerSource(`${CACHE_PREFIX}${buildId}`, precache)
            });
        }
    }],
    build: {
        outDir: 'dist',
        target: 'es2020'
    }
});
