import type { CanvasElement } from './types';
import { fillStops, gradientDefMarkup, hexToRgba, strokeDefMarkup } from './style';
import { clamp, finite } from './utils';

const SVG_DATA_RE = /^data:image\/svg\+xml[;,]/i;
const DRAWABLE = 'path,rect,circle,ellipse,polygon,polyline,line,text';
const NON_GRAPHICS = 'defs,clipPath,mask,marker,pattern,symbol';

export function isSvgDataURL(value: string): boolean {
    return SVG_DATA_RE.test(value);
}

function decodeSvg(value: string): string {
    const comma = value.indexOf(',');
    if (comma < 0) throw new Error('SVG 数据格式无效');
    const header = value.slice(0, comma);
    const body = value.slice(comma + 1);
    if (/;base64$/i.test(header)) {
        const bytes = Uint8Array.from(atob(body), char => char.charCodeAt(0));
        return new TextDecoder().decode(bytes);
    }
    return decodeURIComponent(body);
}

function encodeSvg(value: string): string {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    bytes.forEach(byte => { binary += String.fromCharCode(byte); });
    return 'data:image/svg+xml;base64,' + btoa(binary);
}

function parseSvg(value: string): SVGSVGElement {
    const doc = new DOMParser().parseFromString(decodeSvg(value), 'image/svg+xml');
    const root = doc.documentElement;
    if (root.localName !== 'svg' || doc.querySelector('parsererror')) throw new Error('SVG 内容无效');
    return root as unknown as SVGSVGElement;
}

function drawableNodes(root: SVGSVGElement): SVGElement[] {
    return Array.from(root.querySelectorAll<SVGElement>(DRAWABLE))
        .filter(node => !node.closest(NON_GRAPHICS));
}

export function upgradeEditableSvgs(elements: readonly CanvasElement[], assets: Record<string, string>): void {
    elements.forEach(el => {
        if (el.type !== 'image' || !el.image || el.svgEditable) return;
        const source = assets[el.image.originalAssetId] || assets[el.image.assetId];
        if (!source || !isSvgDataURL(source)) return;
        el.svgEditable = true;
        if (!el.fill.enabled) {
            const fill = svgUniformFill(source);
            if (fill) { el.fill.enabled = true; el.fill.color = fill; }
        }
    });
}

export function svgUniformFill(value: string): string | null {
    if (!isSvgDataURL(value)) return null;
    try {
        const colors = drawableNodes(parseSvg(value)).map(node => {
            const fill = node.style.fill || node.getAttribute('fill') || '#000000';
            return /^#[0-9a-f]{6}$/i.test(fill) ? fill.toLowerCase() : null;
        });
        if (!colors.length || colors.some(color => color !== colors[0])) return null;
        return colors[0];
    } catch { return null; }
}

function paintStyle(node: SVGElement, fill: string | null, stroke: string | null, width: number, dash: string): void {
    if (fill !== null) {
        node.removeAttribute('fill');
        node.style.fill = fill;
    }
    if (stroke !== null) {
        node.removeAttribute('stroke');
        node.removeAttribute('stroke-width');
        node.removeAttribute('stroke-dasharray');
        node.removeAttribute('stroke-dashoffset');
        node.removeAttribute('stroke-linecap');
        node.removeAttribute('stroke-linejoin');
        node.style.stroke = stroke;
        node.style.strokeWidth = String(width);
        node.style.strokeDasharray = dash;
        node.style.strokeLinecap = dash.startsWith('0.1') ? 'round' : 'butt';
        node.style.strokeLinejoin = 'round';
    }
}

export function svgAssetURL(el: CanvasElement, source: string | undefined): string {
    if (!el.svgEditable || !source || !isSvgDataURL(source)) return source || '';
    const st = el.stroke && el.stroke.width > 0 ? el.stroke : null;
    if (!el.fill.enabled && !st) return source;
    try {
        const root = parseSvg(source);
        const nodes = drawableNodes(root);
        if (!nodes.length) return source;
        const id = 'cs_' + el.id;
        const defs: string[] = [];
        let fillPaint: string | null = null;
        if (el.fill.enabled) {
            if (el.fill.mode === 'solid') fillPaint = hexToRgba(el.fill.color, clamp(finite(el.fill.alpha, 1), 0, 1));
            else {
                defs.push(gradientDefMarkup(id + '_f', el.fill.mode, el.fill.angle, el.fill.posX, el.fill.posY,
                    fillStops(el.fill), clamp(finite(el.fill.alpha, 1), 0, 1), el.fill.radialSizeX, el.fill.radialSizeY));
                fillPaint = `url(#${id}_f)`;
            }
        }
        let strokePaint: string | null = null;
        if (st) {
            if (st.gradient) {
                defs.push(strokeDefMarkup(id + '_s', st.gradient));
                strokePaint = `url(#${id}_s)`;
            } else strokePaint = st.color;
        }
        const crop = el.image?.crop;
        if (crop && crop.w > 0 && crop.h > 0) {
            root.setAttribute('viewBox', `${crop.x} ${crop.y} ${crop.w} ${crop.h}`);
            root.setAttribute('width', String(crop.w));
            root.setAttribute('height', String(crop.h));
        }
        const align = st ? st.align : 'center';
        const width = st ? (align === 'center' ? st.width : st.width * 2) : 0;
        const dash = st ? (st.style === 'dashed' ? `${st.width * 3} ${st.width * 2}`
            : st.style === 'dotted' ? `0.1 ${st.width * 1.8}` : '') : '';
        nodes.forEach(node => paintStyle(node, fillPaint, st ? (align === 'center' ? strokePaint : 'none') : null, width, dash));
        if (st && align !== 'center') {
            let defsNode = root.querySelector('defs');
            if (!defsNode) {
                defsNode = root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'defs');
                root.insertBefore(defsNode, root.firstChild);
            }
            defs.forEach(def => {
                const parsed = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${def}</svg>`, 'image/svg+xml');
                Array.from(parsed.documentElement.childNodes).forEach(node => defsNode!.appendChild(root.ownerDocument.importNode(node, true)));
            });
            const overlay = root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g');
            nodes.forEach(node => {
                const clone = node.cloneNode(true) as SVGElement;
                paintStyle(clone, 'none', strokePaint, width, dash);
                overlay.appendChild(clone);
            });
            const viewBox = (root.getAttribute('viewBox') || `0 0 ${root.getAttribute('width') || el.w} ${root.getAttribute('height') || el.h}`)
                .split(/[\s,]+/).map(Number);
            const x = finite(viewBox[0], 0), y = finite(viewBox[1], 0);
            const w = finite(viewBox[2], el.w), h = finite(viewBox[3], el.h);
            const pad = width + 4;
            if (align === 'inside') {
                const clip = root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'clipPath');
                clip.setAttribute('id', id + '_c');
                clip.setAttribute('clipPathUnits', 'userSpaceOnUse');
                nodes.forEach(node => {
                    const shape = node.cloneNode(true) as SVGElement;
                    paintStyle(shape, '#000', null, 0, '');
                    clip.appendChild(shape);
                });
                defsNode.appendChild(clip);
                overlay.setAttribute('clip-path', `url(#${id}_c)`);
            } else {
                const mask = root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'mask');
                mask.setAttribute('id', id + '_m');
                mask.setAttribute('maskUnits', 'userSpaceOnUse');
                mask.setAttribute('x', String(x - pad)); mask.setAttribute('y', String(y - pad));
                mask.setAttribute('width', String(w + pad * 2)); mask.setAttribute('height', String(h + pad * 2));
                const white = root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect');
                white.setAttribute('x', String(x - pad)); white.setAttribute('y', String(y - pad));
                white.setAttribute('width', String(w + pad * 2)); white.setAttribute('height', String(h + pad * 2));
                white.setAttribute('fill', '#fff');
                mask.appendChild(white);
                nodes.forEach(node => {
                    const shape = node.cloneNode(true) as SVGElement;
                    paintStyle(shape, '#000', null, 0, '');
                    mask.appendChild(shape);
                });
                defsNode.appendChild(mask);
                overlay.setAttribute('mask', `url(#${id}_m)`);
            }
            root.appendChild(overlay);
        } else {
            let defsNode = root.querySelector('defs');
            if (!defsNode) {
                defsNode = root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'defs');
                root.insertBefore(defsNode, root.firstChild);
            }
            defs.forEach(def => {
                const parsed = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${def}</svg>`, 'image/svg+xml');
                Array.from(parsed.documentElement.childNodes).forEach(node => defsNode!.appendChild(root.ownerDocument.importNode(node, true)));
            });
        }
        return encodeSvg(new XMLSerializer().serializeToString(root));
    } catch { return source; }
}
