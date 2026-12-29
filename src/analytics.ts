/* 官网访问统计：按需加载第三方统计脚本；未填写 ID 时不发起任何外部请求
 * 配置写在 index.html 的 window.CANVAS_ANALYTICS 中，编辑器页面（app.html）不加载本模块。 */

export interface UmamiConfig {
    src?: string;
    id?: string;
}

export interface CounterConfig {
    /** 计数器命名空间（3–64 位字母、数字、下划线或短横线） */
    namespace?: string;
    /** 计数器 key（3–64 位字母、数字、下划线或短横线） */
    key?: string;
}

export interface AnalyticsConfig {
    /** 百度统计 siteId（hm.js? 后面的那串） */
    baidu?: string;
    /** Google Analytics 4 衡量 ID，形如 G-XXXXXXXXXX */
    ga4?: string;
    /** Umami 脚本地址与 website id（两者都填才生效） */
    umami?: UmamiConfig;
    /** Microsoft Clarity project id */
    clarity?: string;
    /** 页脚显示「本站访问量」：Abacus 免费计数 API，无需注册；服务不可用时自动隐藏 */
    counter?: CounterConfig;
}

export interface AnalyticsController {
    /** 记录自定义事件（CTA 点击、外链点击、FAQ 展开等） */
    track: (name: string, params?: Record<string, unknown>) => void;
    /** 已启用的统计来源，便于调试与测试 */
    enabled: string[];
}

interface AnalyticsWindow extends Window {
    CANVAS_ANALYTICS?: unknown;
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    _hmt?: unknown[][];
    umami?: { track?: (name: string, data?: Record<string, unknown>) => void };
    clarity?: ((...args: unknown[]) => void) & { q?: unknown[][] };
}

const PLACEHOLDER_RE = /^(?:x+|[a-z]+-x+|your[-_ ]|replace|todo|填|请填写)/i;

/** 去掉首尾空白，并把示例占位符（G-XXXXXXXXXX、your-id 等）当作未配置 */
export function cleanAnalyticsId(value: unknown): string {
    if (typeof value !== 'string') return '';
    const id = value.trim();
    if (!id) return '';
    if (PLACEHOLDER_RE.test(id) || /^G?-?X{4,}$/i.test(id)) return '';
    return id;
}

const COUNTER_PART_RE = /^[A-Za-z0-9_-]{3,64}$/;

/** 归一化 index.html 中填写的统计配置，非法值一律忽略 */
export function normalizeAnalyticsConfig(raw: unknown): AnalyticsConfig {
    if (!raw || typeof raw !== 'object') return {};
    const src = raw as Record<string, unknown>;
    const umamiRaw = src.umami && typeof src.umami === 'object' ? (src.umami as UmamiConfig) : {};
    const umamiSrc = typeof umamiRaw.src === 'string' ? umamiRaw.src.trim() : '';
    const umamiId = cleanAnalyticsId(umamiRaw.id);
    const counterRaw = src.counter && typeof src.counter === 'object' ? (src.counter as CounterConfig) : {};
    const namespace = typeof counterRaw.namespace === 'string' ? counterRaw.namespace.trim() : '';
    const key = typeof counterRaw.key === 'string' ? counterRaw.key.trim() : '';
    return {
        baidu: cleanAnalyticsId(src.baidu),
        ga4: cleanAnalyticsId(src.ga4),
        umami: umamiSrc && umamiId ? { src: umamiSrc, id: umamiId } : undefined,
        clarity: cleanAnalyticsId(src.clarity),
        counter: COUNTER_PART_RE.test(namespace) && COUNTER_PART_RE.test(key) ? { namespace, key } : undefined
    };
}

function injectScript(src: string, marker: string, configure?: (script: HTMLScriptElement) => void): void {
    if (document.querySelector(`script[data-analytics="${marker}"]`)) return;
    const script = document.createElement('script');
    script.async = true;
    script.dataset.analytics = marker;
    script.src = src;
    configure?.(script);
    document.head.appendChild(script);
}

function initBaidu(id: string): void {
    const w = window as AnalyticsWindow;
    w._hmt = w._hmt || [];
    injectScript(`https://hm.baidu.com/hm.js?${encodeURIComponent(id)}`, 'baidu');
}

function initGa4(id: string): void {
    const w = window as AnalyticsWindow;
    w.dataLayer = w.dataLayer || [];
    if (typeof w.gtag !== 'function') {
        w.gtag = function gtag(): void {
            w.dataLayer!.push(arguments);
        };
    }
    injectScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`, 'ga4');
    w.gtag('js', new Date());
    // beacon 传输保证用户点击 CTA 跳转编辑器时事件仍能送达
    w.gtag('config', id, { transport_type: 'beacon' });
}

function initUmami(cfg: Required<UmamiConfig>): void {
    injectScript(cfg.src, 'umami', script => {
        script.defer = true;
        script.dataset.websiteId = cfg.id;
    });
}

function initClarity(id: string): void {
    const w = window as AnalyticsWindow;
    if (typeof w.clarity !== 'function') {
        const queue: unknown[][] = [];
        const stub = (...args: unknown[]): void => { queue.push(args); };
        stub.q = queue;
        w.clarity = stub;
    }
    injectScript(`https://www.clarity.ms/tag/${encodeURIComponent(id)}`, 'clarity');
}

function scheduleIdle(run: () => void): void {
    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => run(), { timeout: 3000 });
        return;
    }
    window.setTimeout(run, 1200);
}

/** 页脚访问量计数：Abacus 免费计数 API（CORS 可用、无需注册），加载慢或失败时保持隐藏 */
function initCounter(cfg: Required<CounterConfig>): void {
    const box = document.getElementById('visitCounter');
    const valueEl = document.getElementById('visitCountValue');
    if (!box || !valueEl) return;
    const load = (): void => {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = window.setTimeout(() => controller?.abort(), 6000);
        const url = `https://abacus.jasoncameron.dev/hit/${encodeURIComponent(cfg.namespace)}/${encodeURIComponent(cfg.key)}`;
        fetch(url, { cache: 'no-store', signal: controller?.signal })
            .then(response => (response.ok ? response.json() : Promise.reject(new Error('counter unavailable'))))
            .then((data: { value?: unknown }) => {
                const value = typeof data.value === 'number' ? data.value : Number(data.value);
                if (!Number.isFinite(value)) return;
                valueEl.textContent = value.toLocaleString('zh-CN');
                box.hidden = false;
            })
            .catch(() => { /* 计数服务不可用时保持隐藏，不影响页面 */ })
            .finally(() => window.clearTimeout(timer));
    };
    if (document.readyState === 'complete') scheduleIdle(load);
    else window.addEventListener('load', () => scheduleIdle(load), { once: true });
}

/** 初始化官网统计，返回事件上报控制器；未配置任何来源时 track 为空操作 */
export function initAnalytics(raw?: unknown): AnalyticsController {
    const config = normalizeAnalyticsConfig(raw ?? (typeof window !== 'undefined' ? (window as AnalyticsWindow).CANVAS_ANALYTICS : undefined));
    const enabled: string[] = [];
    const hasDom = typeof window !== 'undefined' && typeof document !== 'undefined';

    if (hasDom) {
        if (config.baidu) { initBaidu(config.baidu); enabled.push('baidu'); }
        if (config.ga4) { initGa4(config.ga4); enabled.push('ga4'); }
        if (config.umami?.src && config.umami.id) { initUmami(config.umami as Required<UmamiConfig>); enabled.push('umami'); }
        if (config.clarity) { initClarity(config.clarity); enabled.push('clarity'); }
        if (config.counter?.namespace && config.counter.key) initCounter(config.counter as Required<CounterConfig>);
    }

    const track = (name: string, params: Record<string, unknown> = {}): void => {
        if (!hasDom) return;
        const w = window as AnalyticsWindow;
        try {
            if (enabled.includes('baidu') && Array.isArray(w._hmt)) {
                const label = Object.entries(params).map(([key, value]) => `${key}=${String(value)}`).join('&').slice(0, 180);
                w._hmt.push(['_trackEvent', '官网', name, label]);
            }
            if (enabled.includes('ga4') && typeof w.gtag === 'function') w.gtag('event', name, params);
            if (enabled.includes('umami') && typeof w.umami?.track === 'function') w.umami.track(name, params);
            if (enabled.includes('clarity') && typeof w.clarity === 'function') w.clarity('event', name);
        } catch {
            /* 统计失败不影响官网正常使用 */
        }
    };

    return { track, enabled };
}

/** 绑定官网上的转化事件：CTA 进入编辑器、外链点击、FAQ 展开 */
export function bindLandingTracking(track: (name: string, params?: Record<string, unknown>) => void): void {
    document.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target : null;
        const cta = target?.closest<HTMLAnchorElement>('a[data-cta]');
        if (cta) {
            track('cta_click', { position: cta.dataset.cta || 'unknown', target: cta.getAttribute('href') || '' });
            return;
        }
        const external = target?.closest<HTMLAnchorElement>('a[href^="http"]');
        if (external) {
            try {
                if (new URL(external.href, location.href).origin !== location.origin) {
                    track('outbound_click', { link: external.href });
                }
            } catch { /* 非法链接忽略 */ }
        }
    }, true);

    document.querySelectorAll<HTMLDetailsElement>('details.faq-item').forEach(item => {
        item.addEventListener('toggle', () => {
            if (!item.open) return;
            const question = item.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) || '';
            track('faq_open', { question });
        });
    });
}
