/* 官网落地页脚本：导航交互、滚动显现与访问统计（页面本身不依赖 JS 也能完整阅读与进入编辑器） */
import './landing.css';
import { bindLandingTracking, initAnalytics } from './analytics';

const analytics = initAnalytics();
bindLandingTracking(analytics.track);

function setupHeader(): void {
    const header = document.getElementById('siteHeader');
    if (!header) return;
    const onScroll = (): void => { header.classList.toggle('is-scrolled', window.scrollY > 8); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
}

function setupMobileNav(): void {
    const toggle = document.getElementById('menuToggle');
    const header = document.getElementById('siteHeader');
    if (!toggle || !header) return;
    const setOpen = (open: boolean): void => {
        header.classList.toggle('nav-open', open);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
    };
    toggle.addEventListener('click', () => setOpen(!header.classList.contains('nav-open')));
    document.querySelectorAll('#siteNav a').forEach(link => link.addEventListener('click', () => setOpen(false)));
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && header.classList.contains('nav-open')) setOpen(false);
    });
    window.addEventListener('resize', () => {
        if (window.innerWidth > 900) setOpen(false);
    });
}

function setupReveal(): void {
    const items = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    if (!items.length) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || typeof IntersectionObserver === 'undefined') return;
    document.documentElement.classList.add('reveal-ready');
    const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
        });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(item => observer.observe(item));
}

setupHeader();
setupMobileNav();
setupReveal();
