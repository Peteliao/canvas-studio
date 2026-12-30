import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cleanAnalyticsId, initAnalytics, normalizeAnalyticsConfig } from '../src/analytics';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const publicFile = (path: string): string => fileURLToPath(new URL(`../public/${path}`, import.meta.url));
const SITE = 'https://peteliao.github.io/canvas-studio/';

interface GraphNode {
    '@type': string;
    [key: string]: unknown;
}

function landingGraph(): GraphNode[] {
    const html = read('../index.html');
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(match).toBeTruthy();
    const data = JSON.parse(match![1]) as { '@graph': GraphNode[] };
    return data['@graph'];
}

describe('官网落地页（index.html）：SEO 与 GEO', () => {
    const html = read('../index.html');

    it('具备完整的标题、描述、关键词、canonical、robots 与社交分享元信息', () => {
        expect(html).toContain('<title>Canvas Studio — 免费开源的离线设计编辑器');
        expect(html).toMatch(/<meta name="description" content="[^"]{60,}"/);
        expect(html).toContain('<meta name="keywords" content="Canvas Studio,离线设计编辑器');
        expect(html).toContain(`<link rel="canonical" href="${SITE}"/>`);
        expect(html).toContain('<meta name="robots" content="index,follow,max-image-preview:large');
        expect(html).toContain('<meta property="og:title"');
        expect(html).toContain(`<meta property="og:url" content="${SITE}"/>`);
        expect(html).toContain(`<meta property="og:image" content="${SITE}og-image.png"/>`);
        expect(html).toContain('<meta property="og:image:width" content="1200"/>');
        expect(html).toContain('<meta name="twitter:card" content="summary_large_image"/>');
        expect(html).toContain('<link rel="manifest" href="./manifest.webmanifest"/>');
    });

    it('是独立的官网页面：只加载落地页脚本，不再引用编辑器样式与入口', () => {
        expect(html).toContain('<script type="module" src="/src/landing.ts"></script>');
        expect(html).not.toContain('href="style.css"');
        expect(html).not.toContain('/src/main.ts');
        expect(html).not.toContain('class="app-shell"');
    });

    it('主标题唯一且 CTA 全部指向编辑器 app.html', () => {
        expect((html.match(/<h1[\s>]/g) || []).length).toBe(1);
        expect(html).toMatch(/<h1 id="hero-title">[^<]*<br\/><span class="hl">离线设计编辑器<\/span><\/h1>/);
        const ctas = [...html.matchAll(/<a [^>]*data-cta="([^"]+)"[^>]*href="\.\/app\.html"|<a [^>]*href="\.\/app\.html"[^>]*data-cta="([^"]+)"/g)];
        const positions = ctas.map(m => m[1] || m[2]);
        expect(positions).toEqual(expect.arrayContaining(['header', 'hero', 'templates', 'quickstart', 'bottom', 'footer']));
    });

    it('结构化数据覆盖 WebSite / WebApplication / FAQPage / HowTo，且与可见内容一致', () => {
        const graph = landingGraph();
        const types = graph.map(node => node['@type']);
        expect(types).toEqual(expect.arrayContaining(['WebSite', 'WebApplication', 'Person', 'FAQPage', 'HowTo']));

        const app = graph.find(node => node['@type'] === 'WebApplication')!;
        expect(app.name).toBe('Canvas Studio');
        expect(app.url).toBe(`${SITE}app.html`);
        expect(app.softwareVersion).toBe('2.8.5');
        expect(app.applicationCategory).toBe('DesignApplication');
        expect((app.offers as { price: string }).price).toBe('0');
        expect(app.isAccessibleForFree).toBe(true);
        expect(app.license).toContain('gpl-3.0');

        const faq = graph.find(node => node['@type'] === 'FAQPage')!;
        const questions = (faq.mainEntity as { name: string; acceptedAnswer: { text: string } }[]);
        expect(questions.length).toBeGreaterThanOrEqual(10);
        const summaries = [...html.matchAll(/<summary>([^<]+)<\/summary>/g)].map(m => m[1].trim());
        expect(summaries.length).toBe(questions.length);
        const visibleAnswers = [...html.matchAll(/<div class="faq-answer"><p>([\s\S]*?)<\/p><\/div>/g)]
            .map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
        expect(visibleAnswers.length).toBe(questions.length);
        summaries.forEach((summary, index) => {
            const question = questions.find(q => q.name === summary);
            expect(question, summary).toBeTruthy();
            // 可见答案与结构化数据逐字一致，避免搜索引擎与生成式引擎读到不同口径
            expect(question!.acceptedAnswer.text.replace(/\s+/g, ' ').trim()).toBe(visibleAnswers[index]);
        });

        const howto = graph.find(node => node['@type'] === 'HowTo')!;
        expect((howto.step as unknown[]).length).toBe(3);
    });

    it('包含产品速览事实表、对比表与关键数据，便于生成式引擎摘录', () => {
        expect(html).toContain('PRODUCT SNAPSHOT');
        expect(html).toContain('Canvas Studio 是什么？');
        expect(html).toContain('GPL-3.0-only');
        expect(html).toContain('v2.8.5');
        expect(html).toContain('PP-OCRv6');
        expect(html).toContain('71 套可编辑模板');
        expect(html).toContain('500 个图层');
        expect(html).toContain('50 种语言');
        expect(html).toMatch(/<time datetime="2026-12-30">/);
    });

    it('声明访问统计配置，默认不加载第三方脚本但启用页脚访问量计数', () => {
        expect(html).toContain('window.CANVAS_ANALYTICS = {');
        expect(html).toContain("counter: { namespace: 'canvas-studio-site', key: 'pageviews' }");
        expect(html).toContain('id="visitCounter"');
        expect(html).toContain('id="visitCountValue"');
        expect(html).not.toContain('busuanzi');
        // 未配置 ID 时不出现任何写死的第三方统计脚本标签
        expect(html).not.toMatch(/<script[^>]+(hm\.baidu\.com|googletagmanager\.com|clarity\.ms|umami)/);
    });

    it('引用的图片与静态资源真实存在', () => {
        const sources = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:webp|png|svg|jpg))"/g)].map(m => m[1]);
        expect(sources.length).toBeGreaterThanOrEqual(9);
        for (const src of sources) {
            expect(existsSync(publicFile(src.replace(/^\//, ''))), src).toBe(true);
        }
        for (const poster of ['00', '01', '04', '07', '10', '11', '13', '18']) {
            expect(html).toContain(`/landing/poster-${poster}.webp`);
            expect(existsSync(publicFile(`landing/poster-${poster}.webp`))).toBe(true);
        }
        const posters = [...html.matchAll(/\/landing\/poster-(\d+)\.webp/g)].map(m => m[1]);
        expect(new Set(posters).size).toBe(8);
    });
});

describe('编辑器页面（app.html）与官网分离', () => {
    const app = read('../app.html');

    it('仍以 /src/main.ts 启动并包含画布应用壳', () => {
        expect(app).toContain('<script type="module" src="/src/main.ts"></script>');
        expect(app).toContain('class="app-shell"');
        expect(app).toContain('id="canvas"');
        expect(app).toContain('<link rel="stylesheet" href="style.css"/>');
    });

    it('拥有独立的标题、描述与 canonical，且不加载官网统计脚本', () => {
        expect(app).toContain('<title>Canvas Studio 编辑器 — 在线离线设计工具');
        expect(app).toMatch(/<meta name="description" content="[^"]+"/);
        expect(app).toContain(`<link rel="canonical" href="${SITE}app.html"/>`);
        expect(app).not.toContain('CANVAS_ANALYTICS');
        expect(app).not.toContain('/src/landing.ts');
    });

    it('提供返回官网的入口', () => {
        expect(app).toContain('href="./"');
        expect(app).toContain('访问官网');
    });
});

describe('SEO / GEO 静态文件', () => {
    it('robots.txt 允许主流搜索引擎与 AI 爬虫，并声明站点地图', () => {
        const robots = readFileSync(publicFile('robots.txt'), 'utf8');
        for (const bot of ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'Bytespider', 'CCBot']) {
            expect(robots).toContain(`User-agent: ${bot}`);
        }
        expect(robots).toContain(`Sitemap: ${SITE}sitemap.xml`);
    });

    it('sitemap.xml 包含官网首页与编辑器页', () => {
        const sitemap = readFileSync(publicFile('sitemap.xml'), 'utf8');
        expect(sitemap).toContain(`<loc>${SITE}</loc>`);
        expect(sitemap).toContain(`<loc>${SITE}app.html</loc>`);
        expect(sitemap).toContain('<lastmod>2026-12-30</lastmod>');
    });

    it('llms.txt 提供面向生成式引擎的简洁产品说明与链接', () => {
        const llms = readFileSync(publicFile('llms.txt'), 'utf8');
        expect(llms.startsWith('# Canvas Studio')).toBe(true);
        expect(llms).toContain(`${SITE}app.html`);
        expect(llms).toContain('GPL-3.0-only');
        expect(llms).toContain('PP-OCRv6');
        expect(llms).toContain('## 常见问题');
    });

    it('分享图与编辑器截图已生成且体积合理', () => {
        const og = publicFile('og-image.png');
        const shot = publicFile('screenshot-editor.webp');
        expect(existsSync(og)).toBe(true);
        expect(existsSync(shot)).toBe(true);
        expect(statSync(og).size).toBeGreaterThan(20_000);
        expect(statSync(shot).size).toBeGreaterThan(20_000);
        expect(statSync(shot).size).toBeLessThan(400_000);
    });
});

describe('访问统计模块（analytics.ts）', () => {
    it('清理空白与示例占位符，只保留真实 ID', () => {
        expect(cleanAnalyticsId('  G-ABC123  ')).toBe('G-ABC123');
        expect(cleanAnalyticsId('')).toBe('');
        expect(cleanAnalyticsId('G-XXXXXXXXXX')).toBe('');
        expect(cleanAnalyticsId('your-id')).toBe('');
        expect(cleanAnalyticsId('TODO')).toBe('');
        expect(cleanAnalyticsId(null)).toBe('');
        expect(cleanAnalyticsId(123)).toBe('');
    });

    it('归一化配置：缺失或非法的字段被忽略，合法的统计来源被保留', () => {
        expect(normalizeAnalyticsConfig(null)).toEqual({});
        expect(normalizeAnalyticsConfig('x')).toEqual({});
        expect(normalizeAnalyticsConfig({
            baidu: 'abc123',
            ga4: 'G-XXXXXXXXXX',
            umami: { src: 'https://umami.example.com/script.js', id: 'site-1' },
            clarity: '',
            counter: { namespace: 'canvas-studio-site', key: 'pageviews' }
        })).toEqual({
            baidu: 'abc123',
            ga4: '',
            umami: { src: 'https://umami.example.com/script.js', id: 'site-1' },
            clarity: '',
            counter: { namespace: 'canvas-studio-site', key: 'pageviews' }
        });
        // Umami 只填一项不生效；计数器 key 过短或含非法字符时忽略
        expect(normalizeAnalyticsConfig({ umami: { src: 'https://u.example/s.js', id: '' } }).umami).toBeUndefined();
        expect(normalizeAnalyticsConfig({ counter: { namespace: 'ab', key: 'pv' } }).counter).toBeUndefined();
        expect(normalizeAnalyticsConfig({ counter: { namespace: 'bad name!', key: 'pageviews' } }).counter).toBeUndefined();
    });

    it('未配置任何来源时初始化不抛错且事件上报为空操作', () => {
        const controller = initAnalytics({});
        expect(controller.enabled).toEqual([]);
        expect(() => controller.track('cta_click', { position: 'hero' })).not.toThrow();
    });
});
