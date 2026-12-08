/* 二维码：模块矩阵与 SVG 生成（纯函数） */
import qrcode from 'qrcode-generator';

export type QrEcLevel = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix { size: number; cells: boolean[][]; }

export const QR_MAX_TEXT = 1500;

export function qrMatrix(text: string, ec: QrEcLevel = 'M'): QrMatrix | null {
    const value = (text || '').trim();
    if (!value || value.length > QR_MAX_TEXT) return null;
    try {
        const qr = qrcode(0, ec);
        qr.addData(value);
        qr.make();
        const size = qr.getModuleCount();
        const cells: boolean[][] = [];
        for (let r = 0; r < size; r++) {
            const row: boolean[] = [];
            for (let c = 0; c < size; c++) row.push(qr.isDark(r, c));
            cells.push(row);
        }
        return { size, cells };
    } catch { return null; }
}

/** 深色模块合并为单条路径，减少节点数量 */
export function qrPathData(m: QrMatrix): string {
    const parts: string[] = [];
    for (let r = 0; r < m.size; r++) {
        let c = 0;
        while (c < m.size) {
            if (!m.cells[r][c]) { c++; continue; }
            let end = c;
            while (end + 1 < m.size && m.cells[r][end + 1]) end++;
            parts.push(`M${c} ${r}h${end - c + 1}v1h-${end - c + 1}z`);
            c = end + 1;
        }
    }
    return parts.join('');
}

export function qrSvgMarkup(m: QrMatrix, color = '#1c2230', margin = 2): string {
    const pad = Math.max(0, Math.round(margin));
    const box = m.size + pad * 2;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" shape-rendering="crispEdges">` +
        `<rect width="${box}" height="${box}" fill="#ffffff"/>` +
        `<g transform="translate(${pad} ${pad})"><path fill="${color}" d="${qrPathData(m)}"/></g></svg>`;
}

export function qrSvgDataURL(m: QrMatrix, color = '#1c2230', margin = 2): string {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qrSvgMarkup(m, color, margin));
}
