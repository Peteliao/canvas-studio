/* 组件缩略图：把组件元素概略绘制为小尺寸 SVG 预览 */
import type { CanvasElement } from './types';
import { componentBounds } from './component-core';
import { shapePoints } from './shapes';
import { clamp, finite, round2 } from './utils';

function shapeMarkup(el: CanvasElement, thumbX: (x: number) => number, thumbY: (y: number) => number, s: number): string {
    const fill = el.fill.enabled ? el.fill.color : 'none';
    const alpha = clamp(finite(el.fill.alpha, 1), 0, 1);
    const stroke = el.stroke && el.stroke.width > 0 ? ` stroke="${el.stroke.color}" stroke-width="${round2(el.stroke.width * s)}"` : '';
    const attrs = ` fill="${fill}" fill-opacity="${round2(alpha)}"${stroke}`;
    if (el.type === 'line') {
        const y = el.y + el.h / 2;
        return `<line x1="${round2(thumbX(el.x))}" y1="${round2(thumbY(y))}" x2="${round2(thumbX(el.x + el.w))}" y2="${round2(thumbY(y))}" stroke="${el.line!.color}" stroke-width="${round2(Math.max(1, el.line!.width * s))}"/>`;
    }
    if (el.type === 'curve') {
        const pts = el.curve!.nodes.map(n => `${round2(thumbX(el.x + n.x * el.w))},${round2(thumbY(el.y + n.y * el.h))}`).join(' ');
        const fillAttr = el.curve!.filled && el.curve!.closed ? attrs : ` fill="none"`;
        return `<polyline points="${pts}"${fillAttr} stroke="${el.line!.color}" stroke-width="${round2(Math.max(1, el.line!.width * s))}"/>`;
    }
    if (el.type === 'text') {
        const color = el.fill.enabled ? el.fill.color : '#5b6472';
        return `<rect x="${round2(thumbX(el.x))}" y="${round2(thumbY(el.y))}" width="${round2(el.w * s)}" height="${round2(el.h * s)}" fill="${color}" fill-opacity=".16" rx="1.5"/>`
            + `<text x="${round2(thumbX(el.x + el.w / 2))}" y="${round2(thumbY(el.y + el.h / 2) + 1.6)}" font-size="${round2(Math.max(6, Math.min(10, el.h * s * 0.7)))}" text-anchor="middle" fill="${color}">T</text>`;
    }
    if (el.type === 'image') {
        return `<rect x="${round2(thumbX(el.x))}" y="${round2(thumbY(el.y))}" width="${round2(el.w * s)}" height="${round2(el.h * s)}" fill="#c7cdd6" fill-opacity=".9" rx="1.5"/>`
            + `<path d="M ${round2(thumbX(el.x + el.w * 0.18))} ${round2(thumbY(el.y + el.h * 0.74))} L ${round2(thumbX(el.x + el.w * 0.42))} ${round2(thumbY(el.y + el.h * 0.42))} L ${round2(thumbX(el.x + el.w * 0.58))} ${round2(thumbY(el.y + el.h * 0.6))} L ${round2(thumbX(el.x + el.w * 0.72))} ${round2(thumbY(el.y + el.h * 0.46))} L ${round2(thumbX(el.x + el.w * 0.84))} ${round2(thumbY(el.y + el.h * 0.74))}" fill="none" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/>`;
    }
    const dyn = shapePoints(el);
    if (dyn) {
        const pts = dyn.map(([x, y]) => `${round2(thumbX(el.x + x * el.w / 100))},${round2(thumbY(el.y + y * el.h / 100))}`).join(' ');
        return `<polygon points="${pts}"${attrs}/>`;
    }
    if (el.type === 'circle') {
        return `<ellipse cx="${round2(thumbX(el.x + el.w / 2))}" cy="${round2(thumbY(el.y + el.h / 2))}" rx="${round2(el.w * s / 2)}" ry="${round2(el.h * s / 2)}"${attrs}/>`;
    }
    return `<rect x="${round2(thumbX(el.x))}" y="${round2(thumbY(el.y))}" width="${round2(el.w * s)}" height="${round2(el.h * s)}" rx="${round2(Math.min(el.borderRadius, el.w / 2, el.h / 2) * s)}"${attrs}/>`;
}

export function componentThumbSVG(elements: readonly CanvasElement[], size = 48): string {
    const bounds = componentBounds(elements);
    const margin = 3;
    const s = Math.max(0.001, (size - margin * 2) / Math.max(bounds.w, bounds.h));
    const ox = margin + (size - margin * 2 - bounds.w * s) / 2;
    const oy = margin + (size - margin * 2 - bounds.h * s) / 2;
    const thumbX = (x: number): number => ox + (x - bounds.x) * s;
    const thumbY = (y: number): number => oy + (y - bounds.y) * s;
    const body = elements.slice()
        .sort((a, b) => a.zIndex - b.zIndex)
        .filter(el => el.visible)
        .map(el => {
            const markup = shapeMarkup(el, thumbX, thumbY, s);
            if (!el.rotation && !el.flipX && !el.flipY) return markup;
            const cx = thumbX(el.x + el.w / 2), cy = thumbY(el.y + el.h / 2);
            const flip = el.flipX || el.flipY ? ` scale(${el.flipX ? -1 : 1} ${el.flipY ? -1 : 1})` : '';
            const translate = flip ? ` translate(${round2(cx)} ${round2(cy)})${flip} translate(${round2(-cx)} ${round2(-cy)})` : '';
            return `<g transform="rotate(${round2(el.rotation || 0)} ${round2(cx)} ${round2(cy)})${translate}">${markup}</g>`;
        })
        .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`;
}

const thumbCache = new Map<string, string>();
const THUMB_CACHE_LIMIT = 200;

export function componentThumbDataURL(elements: readonly CanvasElement[], size = 48): string {
    const key = size + '|' + JSON.stringify(elements);
    const cached = thumbCache.get(key);
    if (cached) return cached;
    const svg = componentThumbSVG(elements, size);
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    if (thumbCache.size >= THUMB_CACHE_LIMIT) thumbCache.clear();
    thumbCache.set(key, url);
    return url;
}
