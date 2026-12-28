import { describe, expect, it } from 'vitest';
import '../src/state';
import {
    buildHybridDocument, clusterBoxesToParagraphs, DEFAULT_POST_PARAMS, detectTableGridLinesPixels,
    postProcessOcr, recognizeTableStructure, recognizeTableStructures
} from '../src/ocr-core';
import type { OcrRecItem, OcrStructuredLine, OcrTableResult, Quad } from '../src/ocr-core';

function makeItem(id: number, cx: number, cy: number, w: number, h: number, text: string): OcrRecItem {
    const x0 = cx - w / 2, y0 = cy - h / 2, x1 = cx + w / 2, y1 = cy + h / 2;
    const quad: Quad = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    return {
        id, rawQuad: quad, unclipQuad: quad, area: w * h, w, h, angle: 0, detScore: 0.95,
        recW: 64, T: 8, rotated: false, cropRgba: new Uint8ClampedArray(0), cropW: 1, cropH: 1,
        text, score: 0.95, geoScore: 0.95, chars: [], dropped: false, normText: text, origIdx: id - 1,
        rx0: x0, ry0: y0, rx1: x1, ry1: y1, rectW: w, rectH: h, rcx: cx, rcy: cy
    } as OcrRecItem;
}

/**
 * 构造一张“简历式”多区段表单图：
 * - 全部为浅灰细线（240~246），且没有一条贯穿全高的内部竖线（均被通栏标题分段）
 * - 右上角照片框跨 3 行（行 1~3 的横线只画到 x=350）
 * - 两个通栏灰底标题行（242 底色）
 * - 3×4 空网格（仅浅灰线，无文字）
 */
function buildResumeFormImage(): { rgba: Uint8ClampedArray; w: number; h: number } {
    const w = 480, h = 430;
    const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
    const setPx = (x: number, y: number, v: number): void => {
        const i = (y * w + x) * 4;
        rgba[i] = v; rgba[i + 1] = v; rgba[i + 2] = v; rgba[i + 3] = 255;
    };
    const fillRect = (x0: number, y0: number, x1: number, y1: number, v: number): void => {
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPx(x, y, v);
    };
    const hLine = (y: number, x0: number, x1: number, v = 240): void => {
        for (let x = x0; x <= x1; x++) setPx(x, y, v);
    };
    const vLine = (x: number, y0: number, y1: number, v = 240): void => {
        for (let y = y0; y <= y1; y++) setPx(x, y, v);
    };
    // 通栏灰底标题带（个人简历 / 教育背景）
    fillRect(31, 21, 449, 59, 242);
    fillRect(31, 151, 449, 189, 242);
    // 外框（244 极浅灰）
    hLine(20, 30, 450, 244); hLine(400, 30, 450, 244);
    vLine(30, 20, 400, 244); vLine(450, 20, 400, 244);
    // 内部横线：行 1~3 的横线只画到照片框左边界 x=350
    hLine(60, 30, 450, 240);
    hLine(90, 30, 350, 240); hLine(120, 30, 350, 240); hLine(150, 30, 450, 240);
    hLine(190, 30, 450, 240);
    // 空网格横线用 246 极浅灰
    hLine(220, 30, 450, 246); hLine(250, 30, 450, 246);
    hLine(280, 30, 450, 240); hLine(320, 30, 450, 240); hLine(360, 30, 450, 240);
    // 分段竖线（没有一条贯穿全高）
    vLine(100, 60, 150, 240); vLine(180, 60, 90, 240); vLine(250, 60, 120, 240); vLine(350, 60, 150, 240);
    vLine(140, 190, 280, 246); vLine(280, 190, 280, 246); vLine(360, 190, 280, 246);
    vLine(100, 280, 400, 240); vLine(180, 280, 320, 240); vLine(260, 280, 320, 240);
    return { rgba, w, h };
}

function resumeFormItems(): OcrRecItem[] {
    const spec: [string, number, number, number, number][] = [
        ['个人简历', 240, 40, 90, 20],
        ['姓名', 65, 75, 28, 14], ['性别', 215, 75, 28, 14], ['出生年月', 300, 75, 56, 14],
        ['籍贯', 65, 105, 28, 14], ['毕业院校', 300, 105, 56, 14],
        ['身高', 65, 135, 28, 14], ['身份证', 225, 135, 42, 14],
        ['教育背景', 240, 170, 56, 14],
        ['最高学历', 65, 300, 56, 14], ['选修专业', 220, 300, 56, 14],
        ['所学专业', 65, 333, 56, 14], ['课 程', 65, 347, 40, 14],
        ['个人技能', 65, 380, 56, 14]
    ];
    return spec.map(([text, cx, cy, w, h], i) => makeItem(i + 1, cx, cy, w, h, text));
}

describe('表格网格检测：浅灰细线 + 分段竖线（简历表单回归）', () => {
    it('检出亮度 240~246 的浅灰线与全部被分段打断的竖线', () => {
        const { rgba, w, h } = buildResumeFormImage();
        const lines = detectTableGridLinesPixels(rgba, w, h);
        // 12 条横线：20/60/90/120/150/190/220/250/280/320/360/400
        expect(lines.hLines.length).toBe(12);
        // 10 个竖线坐标：30/100/140/180/250/260/280/350/360/450（含被标题带打断的分段竖线）
        expect(lines.vLines.length).toBe(10);
        for (const x of [100, 180, 250, 350, 140, 280, 360, 260]) {
            expect(lines.vLines.some(v => Math.abs(v - x) <= 3)).toBe(true);
        }
        // 分段竖线带起止端点：x=100 在行 1~3 与行 8~10 各有一段
        const at100 = lines.vSegments.filter(s => Math.abs(s.pos - 100) <= 3);
        expect(at100.length).toBeGreaterThanOrEqual(2);
        expect(at100.some(s => s.start <= 62 && s.end >= 148)).toBe(true);
        expect(at100.some(s => s.start <= 282 && s.end >= 358)).toBe(true);
        // 行 1~3 的横线只覆盖到照片框左边界，不能贯穿到右外框
        const at90 = lines.hSegments.filter(s => Math.abs(s.pos - 90) <= 3);
        expect(at90.length).toBe(1);
        expect(at90[0].end).toBeLessThan(380);
    });

    it('并查集还原跨行照片框、通栏标题、空网格与双行标签', () => {
        const { rgba, w, h } = buildResumeFormImage();
        const table = recognizeTableStructure(rgba, w, h, resumeFormItems());
        expect(table).not.toBeNull();
        const t = table!;
        expect(t.method).toBe('bordered');
        expect(t.nRows).toBe(11);
        expect(t.nCols).toBe(9);
        expect(t.headerRows).toBe(1);
        const anchors = t.matrix.flat().filter(c => !c.hidden);
        const cell = (text: string) => anchors.find(c => c.text.includes(text))!;
        // 通栏灰底标题
        expect(cell('个人简历').colSpan).toBe(9);
        expect(cell('个人简历').bgColor).toBe('#f2f2f2');
        expect(cell('教育背景').colSpan).toBe(9);
        expect(cell('教育背景').bgColor).toBe('#f2f2f2');
        // 右上角照片框：行 1~3 合并为 1 格（rowSpan=3），横向跨 350..450 两列（全局网格在 x=360 有来自空网格的分段竖线）
        const photo = t.matrix[1][7];
        expect(photo.text).toBe('');
        expect(photo.rowSpan).toBe(3);
        expect(photo.colSpan).toBe(2);
        expect(t.matrix[1][8].hidden).toBe(true);
        expect(t.matrix[2][7].hidden).toBe(true);
        expect(t.matrix[2][8].hidden).toBe(true);
        expect(t.matrix[2][8].anchorRow).toBe(1);
        expect(t.matrix[2][8].anchorCol).toBe(7);
        expect(t.matrix[3][8].hidden).toBe(true);
        // 照片框内没有横线，因此行 2/3 的其他格仍独立存在
        expect(t.matrix[2][0].text).toBe('籍贯');
        expect(t.matrix[3][0].text).toBe('身高');
        // 3×4 空网格完整保留（行 5~7 各 4 个可见空单元格）
        for (const r of [5, 6, 7]) {
            const visible = t.matrix[r].filter(c => !c.hidden);
            expect(visible).toHaveLength(4);
            expect(visible.every(c => c.text === '')).toBe(true);
        }
        // 宽度按实际线段合并：最高学历 1 列、选修专业跨 2 列、右侧输入格跨 4 列
        expect(cell('最高学历').colSpan).toBe(1);
        expect(cell('选修专业').colSpan).toBe(2);
        // 双行换行标签在单元格内聚合并折叠 CJK 间空白
        expect(cell('所学专业').text).toBe('所学专业课程');
        // 普通资料行不应被误判为表头
        expect(cell('姓名').row).toBe(1);
        expect(t.csvText).toContain('所学专业课程');
        expect(t.mdTable).toContain('个人简历');
    });

    it('多行密集段落字号取单行中位数，不再按整段总高度放大', () => {
        const w = 240, h = 200;
        const img = new Uint8ClampedArray(w * h * 4).fill(255);
        const texts = ['最高学历', '选修专业', '所学专业', '个人技能'];
        const items: OcrRecItem[] = [];
        for (let i = 0; i < texts.length; i++) {
            const y0 = 20 + i * 24; // 行高 18、行距 6 → 间距小于 0.72*avgH，会合并为同一段
            for (let y = y0 + 4; y < y0 + 14; y++) {
                for (let x = 20; x < 100; x++) {
                    const k = (y * w + x) * 4;
                    img[k] = 20; img[k + 1] = 20; img[k + 2] = 20; img[k + 3] = 255;
                }
            }
            items.push(makeItem(i + 1, 60, y0 + 9, 80, 18, texts[i]));
        }
        const post = postProcessOcr(items, w, h, DEFAULT_POST_PARAMS, 'small', true);
        const paras = clusterBoxesToParagraphs(items, w, h, DEFAULT_POST_PARAMS, img, post);
        expect(paras).toHaveLength(1);
        const bbH = paras[0].bbox.y1 - paras[0].bbox.y0;
        expect(bbH).toBeGreaterThan(80); // 4 行合并成的大包围盒（旧实现据此算出 ~70px 巨型字号）
        expect(paras[0].visual.fontSize).toBeLessThan(24);
        expect(paras[0].visual.fontSize).toBeGreaterThanOrEqual(10);
        expect(paras[0].visual.textColor).toBe('#141414');
    });

    it('无像素回退按实际行数而非文本框个数均分段落高度', () => {
        const w = 300, h = 160;
        const items: OcrRecItem[] = [];
        // 2 行、每行 2 个并排文本框，行距 6 → 合并为同一段
        const rows = [[20, 26], [44, 50]];
        let id = 0;
        for (const [y0, y1] of rows) {
            items.push(makeItem(++id, 60, y0 + 9, 60, 18, '左侧标签'));
            items.push(makeItem(++id, 180, y0 + 9, 60, 18, '右侧标签'));
        }
        const post = postProcessOcr(items, w, h, DEFAULT_POST_PARAMS, 'small', true);
        const paras = clusterBoxesToParagraphs(items, w, h, DEFAULT_POST_PARAMS, undefined, post);
        expect(paras).toHaveLength(1);
        // bb.h=42，按 2 行均分 rowH=21 → fontSize≈17；旧实现按 4 个文本框均分只会得到 8
        expect(paras[0].visual.fontSize).toBeGreaterThanOrEqual(14);
        expect(paras[0].visual.fontSize).toBeLessThanOrEqual(22);
    });
});

describe('无线表多段区块与混合版面交错渲染', () => {
    const W = 400, H = 300;
    const buildItems = (): OcrRecItem[] => {
        const items: OcrRecItem[] = [];
        let id = 0;
        const add = (cx: number, cy: number, w: number, text: string): void => {
            items.push(makeItem(++id, cx, cy, w, 16, text));
        };
        add(200, 12, 90, '季度汇总表'); // 顶部标题（单框行，不参与表格行带）
        for (let r = 0; r < 3; r++) { add(80, 40 + r * 30, 60, `A${r}`); add(240, 40 + r * 30, 60, `甲${r}`); }
        add(200, 140, 340, '第二季度明细'); // 通栏分隔标题（宽度 > 78% 图宽，打断行带）
        for (let r = 0; r < 3; r++) { add(80, 180 + r * 30, 60, `B${r}`); add(240, 180 + r * 30, 60, `乙${r}`); }
        add(200, 280, 90, '备注：数据已核对'); // 底部备注
        return items;
    };

    it('不再只取最长行带：单图检出多个无线表格区块并按 Y 排序', () => {
        const tables = recognizeTableStructures(undefined, W, H, buildItems());
        expect(tables).toHaveLength(2);
        expect(tables.every(t => t.method === 'borderless')).toBe(true);
        expect(tables[0].nRows).toBe(3);
        expect(tables[1].nRows).toBe(3);
        expect(tables[0].rowYs[0]).toBeLessThan(tables[1].rowYs[0]);
        expect(tables[0].csvText).toContain('A0');
        expect(tables[0].csvText).not.toContain('B0');
        expect(tables[1].csvText).toContain('B0');
        // 兼容入口仍返回第一张表
        expect(recognizeTableStructure(undefined, W, H, buildItems())).toEqual(tables[0]);
    });

    it('postProcessOcr 产出 tableResults，混合版面按 文本→表格→文本→表格→文本 交错', () => {
        const post = postProcessOcr(buildItems(), W, H, { ...DEFAULT_POST_PARAMS, xycut: false }, 'small', false);
        expect(post.tableResults).toHaveLength(2);
        expect(post.tableResult).toEqual(post.tableResults![0]);
        expect(post.hybridBlocks.map(b => b.type)).toEqual(['text', 'table', 'text', 'table', 'text']);
        const md = post.markdown;
        // norm_fullwidth 会把全角冒号转半角
        const order = ['季度汇总表', 'A0', '第二季度明细', 'B0', '备注:数据已核对'].map(s => md.indexOf(s));
        expect(order.every(i => i >= 0)).toBe(true);
        expect(order).toEqual(order.slice().sort((a, b) => a - b));
        expect(post.jsonText).toContain('"table_count": 2');
    });

    it('buildHybridDocument 兼容传入多表数组并保留表间文字', () => {
        const tables = recognizeTableStructures(undefined, W, H, buildItems());
        const items = buildItems();
        const mkLine = (item: OcrRecItem, order: number, isNewPara: boolean): OcrStructuredLine => ({
            groupIndex: 0, isNewPara, isNewCol: false, colLabel: '',
            entries: [{ id: item.id, origIdx: item.origIdx ?? 0, order, text: item.text, score: 0.95, dropped: false }]
        });
        const top = items[0], mid = items[7], bottom = items[items.length - 1];
        const ordered = items.map((it, i) => ({ ...it, order: i + 1 }));
        const lines = [mkLine(top, 1, false), mkLine(mid, 2, true), mkLine(bottom, 3, true)];
        const hybrid = buildHybridDocument(lines, tables as OcrTableResult[], ordered);
        expect(hybrid.blocks.map(b => b.type)).toEqual(['text', 'table', 'text', 'table', 'text']);
        expect(hybrid.blocks.filter(b => b.type === 'table')).toHaveLength(2);
        expect(hybrid.markdown.indexOf('第二季度明细')).toBeGreaterThan(hybrid.markdown.indexOf('A0'));
        expect(hybrid.markdown.indexOf('第二季度明细')).toBeLessThan(hybrid.markdown.indexOf('B0'));
    });
});
