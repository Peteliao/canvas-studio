import { defineConfig } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// 每次构建生成新的 buildId，用于同源 version.json 与离线缓存版本检测
const buildId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const CACHE_PREFIX = 'canvas-studio-';

function manifestSource(svgIcon: string, pngIcon: string): string {
    return JSON.stringify({
        name: 'Canvas Studio — 离线设计编辑器',
        short_name: 'Canvas Studio',
        description: '浏览器里开箱即用的离线设计编辑器：矢量绘图、PSD 导入、CAD 标注、二维码与 PP-OCRv6 离线文字识别',
        start_url: './app.html',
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
    return `/* 构建时生成：首次联网打开后缓存应用外壳与缩略图，字体/大图按需缓存 */
const CACHE_PREFIX = 'canvas-studio-';
const CACHE_NAME = ${JSON.stringify(cacheName)};
const POSTER_CACHE = CACHE_NAME + '-poster';
const POSTER_CACHE_MAX = 60;
const PRECACHE = ${JSON.stringify(precache, null, 2)};

self.addEventListener('install', event => {
    // 首次安装无旧 SW 时会自动接管；更新包保持 waiting，等用户点击「立即更新」后发 SKIP_WAITING
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache =>
            Promise.all(PRECACHE.map(url => cache.add(url).catch(() => undefined)))
        )
    );
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        const stale = keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME && !k.endsWith('-poster')).sort();
        // 保留上一版缓存，避免旧页面在更新瞬间懒加载资源失败
        await Promise.all(stale.slice(0, -1).map(k => caches.delete(k)));
        await self.clients.claim();
    })());
});

self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function trimCache(name, maxEntries) {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    if (keys.length > maxEntries) {
        await Promise.all(keys.slice(0, keys.length - maxEntries).map(k => cache.delete(k)));
    }
}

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

    // 页面导航：始终先取网络（保证新版本能加载），离线时编辑器回退 app.html、官网回退 index.html
    if (request.mode === 'navigate') {
        const fallback = new URL(request.url).pathname.endsWith('/app.html') ? './app.html' : './index.html';
        event.respondWith(networkFirst(request, fallback));
        return;
    }
    // 版本清单必须走网络，否则永远检测不到新版本；离线时用缓存副本
    if (url.pathname.endsWith('/version.json')) {
        event.respondWith(networkFirst(request, './version.json'));
        return;
    }
    // 模板高清大图：独立缓存 + 最多保留 60 张，避免长期浏览无限膨胀
    if (url.pathname.includes('/templates/poster/')) {
        event.respondWith((async () => {
            const cache = await caches.open(POSTER_CACHE);
            const cached = await cache.match(request, { ignoreVary: true });
            if (cached) return cached;
            const response = await fetch(request);
            if (response.ok && response.type === 'basic') {
                await cache.put(request, response.clone());
                await trimCache(POSTER_CACHE, POSTER_CACHE_MAX);
            }
            return response;
        })());
        return;
    }
    // OCR 模型由 IndexedDB/OPFS 独立持久化，避免与 Cache Storage 重复占用数十/上百 MB
    if (url.pathname.includes('/ocr/models/')) {
        event.respondWith(fetch(request));
        return;
    }
    // 哈希资源、缩略图、字体与 public/ort/ 伴随文件（.mjs 预缓存、.wasm 首次按需缓存）：缓存优先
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
            const ortDir = fileURLToPath(new URL('./public/ort', import.meta.url));
            server.middlewares.use((req, res, next) => {
                const path = req.url?.split('?')[0] || '';
                if (path === '/manifest.webmanifest') {
                    res.statusCode = 200;
                    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
                    res.end(manifestSource('favicon.svg', 'apple-touch-icon.png'));
                    return;
                }
                // Vite 6 dev server 对 public/ 下动态请求的 .mjs?import 会返回 500；
                // ORT WebGPU 运行时按 wasmPaths 动态加载伴随 .mjs，直接以 JS 返回
                if (/^\/ort\/[A-Za-z0-9_.-]+\.mjs$/.test(path)) {
                    const name = path.slice('/ort/'.length);
                    try {
                        const source = readFileSync(`${ortDir}/${name}`);
                        res.statusCode = 200;
                        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
                        res.setHeader('Cache-Control', 'no-cache');
                        res.end(source);
                        return;
                    } catch { /* 文件不存在则交还后续中间件 */ }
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
            // 字体文件与 ag-psd 懒加载 chunk 不首访预缓存（首次使用时由运行时缓存写入）；模板缩略图小且重要，离线可看
            const thumbsDir = fileURLToPath(new URL('./public/templates/_thumbs', import.meta.url));
            const thumbs = readdirSync(thumbsDir).filter(f => /\.webp$/i.test(f)).sort().map(f => `./templates/_thumbs/${f}`);
            // ORT 伴随 .mjs 体积很小，随外壳预缓存；.wasm 较大，首次按需请求时由 sw.js 通用缓存策略写入 Cache Storage
            const ortDir = fileURLToPath(new URL('./public/ort', import.meta.url));
            const ortScripts = readdirSync(ortDir).filter(f => /\.mjs$/i.test(f)).sort().map(f => `./ort/${f}`);
            // 官网首屏截图与模板画廊图随外壳预缓存，断网打开官网也有完整画面
            const landingDir = fileURLToPath(new URL('./public/landing', import.meta.url));
            const landingImgs = readdirSync(landingDir).filter(f => /\.webp$/i.test(f)).sort().map(f => `./landing/${f}`);
            const precache = [...new Set([
                './', './index.html', './app.html', './version.json', './manifest.webmanifest',
                './screenshot-editor.webp',
                ...landingImgs,
                ...files.filter(f => !/\.(?:woff2?|ttf|otf)$/i.test(f) && !/^assets\/ag-psd-.*\.js$/i.test(f)).map(f => `./${f}`),
                ...thumbs,
                ...ortScripts
            ])];
            this.emitFile({
                type: 'asset',
                fileName: 'sw.js',
                source: serviceWorkerSource(`${CACHE_PREFIX}${buildId}`, precache)
            });
        }
    }],
    // 冷启动动态 import 的重模块图在并行跑全量单测（尤其是 GitHub Actions 2 核 runner）时可能远超默认 5s；
    // vmThreads 避免 Windows 下 forks/threads 池重复加载 @vitest/runner 导致 runner.config 缺失
    test: { testTimeout: 60000, pool: 'vmThreads' },
    // ORT 的 .wasm 由 public/ort/ 在运行时按路径加载，禁止预打包内联进 JS
    optimizeDeps: {
        exclude: ['onnxruntime-web', 'onnxruntime-web/wasm']
    },
    worker: {
        format: 'es'
    },
    build: {
        outDir: 'dist',
        emptyOutDir: false,
        target: 'es2020',
        rollupOptions: {
            // 多页入口：index.html 为官网落地页，app.html 为画布编辑器
            input: {
                main: fileURLToPath(new URL('./index.html', import.meta.url)),
                app: fileURLToPath(new URL('./app.html', import.meta.url))
            },
            output: {
                manualChunks(id) {
                    if (id.includes('node_modules/ag-psd')) return 'ag-psd';
                    return undefined;
                }
            }
        }
    }
});
