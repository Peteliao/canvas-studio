/* 轻量原生矢量模板库：36 套高频版式（12 套基础 + 24 套高设计感新增），覆盖社媒 / 横版 / 信息图 / 印刷，每套 3–4 组配色
 * 纯数据，无 DOM 依赖；与 template-core.ts 的引擎配合生成画布元素与 SVG 预览。
 */
import { QR_DEMO_URL } from './qr-core';
import type { VectorElementSpec, VectorTemplate } from './template-core';
import { VECTOR_TEMPLATES_EXTRA } from './template-vector-extra-data';

/** A4 价目表明细：原生 table 元素，沿用原线条版的列边界（x=700）与 88px 行距、30px 顶部基线 */
function priceTable(rows: [string, string][], y: number): VectorElementSpec {
    return {
        type: 'table', x: 90, y, w: 1060, h: rows.length * 88,
        name: '价目明细表',
        table: {
            rows: rows.map(([n, p]) => [n, p]),
            colWidths: [610 / 1060, 450 / 1060],
            presetStyle: 'minimal',
            borderWidth: 0,
            headerRows: 0,
            zebra: false,
            headerBg: 'transparent', evenBg: 'transparent', oddBg: 'transparent',
            cellPadding: 0,
            cellPaddingTop: 30,
            lineHeight: 1.25,
            fontFamily: SANS,
            fontSize: 30,
            textColor: 'ink',
            colStyles: {
                0: { align: 'left', vAlign: 'top' },
                1: { align: 'right', vAlign: 'top', fontWeight: 600 }
            }
        }
    };
}

const P = {
    cream: { id: 'cream', name: '奶油纸感', bg: '#f5f1e8', surface: '#ffffff', accent: '#1e1b18', accent2: '#c9dc4e', ink: '#1e1b18', muted: '#8a8578', line: '#e3ddd0' },
    midnight: { id: 'midnight', name: '午夜墨金', bg: '#14130f', surface: '#1f1e19', accent: '#c9a45c', accent2: '#e8d9ae', ink: '#f2ebdc', muted: '#9a958a', line: '#2e2c25' },
    cobalt: { id: 'cobalt', name: '钴蓝纸白', bg: '#edf0f7', surface: '#ffffff', accent: '#2b4fd6', accent2: '#7fa0ff', ink: '#111b33', muted: '#6b7693', line: '#dce2f0' },
    sage: { id: 'sage', name: '鼠尾草绿', bg: '#ecefe6', surface: '#ffffff', accent: '#2f5d4a', accent2: '#a9c4ae', ink: '#17231b', muted: '#6e7c71', line: '#dde5da' },
    sunset: { id: 'sunset', name: '落日橘', bg: '#fff1e6', surface: '#ffffff', accent: '#e4572e', accent2: '#f4a261', ink: '#2a1810', muted: '#8a6a5a', line: '#f5decd' },
    violet: { id: 'violet', name: '紫罗兰', bg: '#f1eefb', surface: '#ffffff', accent: '#6c3fd6', accent2: '#b79bf5', ink: '#221541', muted: '#6f6590', line: '#e2dcf6' },
    blush: { id: 'blush', name: '蜜桃粉', bg: '#fff0f2', surface: '#ffffff', accent: '#d9456b', accent2: '#f7a8bc', ink: '#33111c', muted: '#8c6672', line: '#f7dce2' },
    cyber: { id: 'cyber', name: '赛博霓虹', bg: '#0b0e1a', surface: '#141a2e', accent: '#22d3ee', accent2: '#a855f7', ink: '#eaf2ff', muted: '#7c8aa8', line: '#1e2740' },
    olive: { id: 'olive', name: '橄榄米', bg: '#efede3', surface: '#fdfdf8', accent: '#5c6b3c', accent2: '#a9b57e', ink: '#232819', muted: '#6e735f', line: '#dee0ce' },
    rose: { id: 'rose', name: '玫瑰金', bg: '#fbf3f0', surface: '#ffffff', accent: '#a8553c', accent2: '#e0a08a', ink: '#2e1811', muted: '#8b6c60', line: '#efddd6' },
    aqua: { id: 'aqua', name: '浅湖蓝', bg: '#eaf6f7', surface: '#ffffff', accent: '#12808c', accent2: '#7ccbd3', ink: '#0e2b2f', muted: '#5f7f84', line: '#d6e9eb' },
    graphite: { id: 'graphite', name: '石墨灰', bg: '#f2f3f5', surface: '#ffffff', accent: '#2b3440', accent2: '#8a94a6', ink: '#141a22', muted: '#6e7684', line: '#e1e4e9' },
    neon: { id: 'neon', name: '霓虹洋红', bg: '#120a18', surface: '#1d1226', accent: '#f43f9e', accent2: '#ffd166', ink: '#fdecf7', muted: '#a08cb0', line: '#2a1a38' },
    tea: { id: 'tea', name: '抹茶绿', bg: '#edf3e4', surface: '#ffffff', accent: '#4c7a3a', accent2: '#a9ce8c', ink: '#1b2a14', muted: '#66785c', line: '#dce8ce' },
    indigo: { id: 'indigo', name: '静谧靛蓝', bg: '#eef0fa', surface: '#ffffff', accent: '#3b3ba8', accent2: '#8e8ee0', ink: '#141438', muted: '#6a6a93', line: '#e0e1f4' },
    sand: { id: 'sand', name: '沙棕温润', bg: '#f2ebe2', surface: '#fffdfa', accent: '#8a5a2b', accent2: '#d9a566', ink: '#2b1d0e', muted: '#7c6b58', line: '#e6dccc' }
};

const SERIF = '"Noto Serif SC", serif';
const SANS = '"Noto Sans SC", sans-serif';

/* ========================================================================
 * 1. 干货清单卡（3:4 · 1242×1660）
 * ===================================================================== */
const checklist: VectorTemplate = {
    id: 'v-social-checklist', no: 'V01', name: '干货清单卡', en: 'Checklist Note',
    desc: '编号圆徽章 + 标题亮点条 + 分栏要点 + 底部引导条，小红书干货笔记的高转化骨架。',
    tags: ['小红书', '清单', '干货', '3:4'],
    group: 'social', w: 1242, h: 1660,
    palettes: [P.cream, P.cobalt, P.sage, P.blush],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1242, h: 1660, fill: 'bg' },
        { type: 'rect', x: 0, y: 0, w: 1242, h: 18, fill: 'accent2' },
        { type: 'circle', x: 96, y: 110, w: 130, h: 130, fill: 'accent' },
        { type: 'text', x: 96, y: 137, w: 130, h: 80, text: '01', fontSize: 64, fontWeight: 700, align: 'center', fill: '#ffffff' },
        { type: 'text', x: 270, y: 120, w: 880, h: 110, text: '5 个效率技巧', fontSize: 76, fontWeight: 700, fill: 'ink' },
        { type: 'text', x: 270, y: 232, w: 880, h: 56, text: '新手也能立刻上手的日常方法', fontSize: 32, fill: 'muted' },
        { type: 'line', x: 96, y: 382, w: 1050, h: 3, fill: 'line', lineWidth: 3 },
        ...[0, 1, 2, 3].flatMap((i): VectorElementSpec[] => {
            const y = 430 + i * 250;
            return [
                { type: 'rect' as const, x: 96, y, w: 1050, h: 210, fill: 'surface', radius: 28 },
                { type: 'circle' as const, x: 136, y: y + 42, w: 76, h: 76, fill: 'accent2' },
                { type: 'text' as const, x: 136, y: y + 62, w: 76, h: 46, text: '0' + (i + 1), fontSize: 30, fontWeight: 700, align: 'center', fill: 'ink' },
                { type: 'text' as const, x: 250, y: y + 40, w: 860, h: 62, text: ['先做减法，再谈效率', '把重复动作写成模板', '每天固定 30 分钟深度', '清单化推进，随时复盘'][i], fontSize: 42, fontWeight: 700, fill: 'ink' },
                { type: 'text' as const, x: 250, y: y + 112, w: 860, h: 80, text: ['砍掉不必要的流程，专注真正产生价值的环节。', '让重复的事情自动发生，而不是靠记忆驱动。', '关闭通知，留出一段不被打扰的完整时间。', '用一张清单记录进度，成就感会推着你继续。'][i], fontSize: 28, fill: 'muted', lineHeight: 1.4 }
            ];
        }),
        { type: 'rect', x: 0, y: 1430, w: 1242, h: 230, fill: 'accent' },
        { type: 'text', x: 96, y: 1502, w: 1050, h: 80, text: '收藏起来，慢慢看 →', fontSize: 46, fontWeight: 700, fill: '#ffffff' }
    ]
};

/* ========================================================================
 * 2. 产品 / 观点对比卡（3:4 · 1242×1660）
 * ===================================================================== */
const compare: VectorTemplate = {
    id: 'v-social-compare', no: 'V02', name: '观点对比卡', en: 'Comparison Card',
    desc: '左右双栏 PK 对比 + 中间 VS 徽章 + 底部结论条，适合观点输出与产品对比。',
    tags: ['小红书', '对比', '观点', '3:4'],
    group: 'social', w: 1242, h: 1660,
    palettes: [P.graphite, P.sunset, P.violet, P.olive],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1242, h: 1660, fill: 'bg' },
        { type: 'text', x: 96, y: 118, w: 1050, h: 50, text: '观点对决', fontSize: 32, align: 'center', fill: 'muted', letterSpacing: 8 },
        { type: 'text', x: 96, y: 186, w: 1050, h: 110, text: '我们到底差在哪？', fontSize: 72, fontWeight: 700, align: 'center', fill: 'ink' },
        { type: 'rect', x: 521, y: 320, w: 200, h: 8, fill: 'accent2', radius: 4 },
        { type: 'rect', x: 70, y: 400, w: 520, h: 880, fill: 'surface', radius: 40 },
        { type: 'rect', x: 652, y: 400, w: 520, h: 880, fill: 'surface', radius: 40 },
        { type: 'rect', x: 110, y: 450, w: 180, h: 62, fill: 'accent2', radius: 31 },
        { type: 'text', x: 110, y: 468, w: 180, h: 44, text: '方案 A', fontSize: 26, fontWeight: 700, align: 'center', fill: 'ink' },
        { type: 'rect', x: 952, y: 450, w: 180, h: 62, fill: 'accent', radius: 31 },
        { type: 'text', x: 952, y: 468, w: 180, h: 44, text: '方案 B', fontSize: 26, fontWeight: 700, align: 'center', fill: '#ffffff' },
        { type: 'text', x: 110, y: 560, w: 440, h: 90, text: '传统做法', fontSize: 48, fontWeight: 700, fill: 'ink' },
        { type: 'text', x: 692, y: 560, w: 440, h: 90, text: '轻量做法', fontSize: 48, fontWeight: 700, fill: 'ink' },
        ...[0, 1, 2].flatMap((i): VectorElementSpec[] => {
            const y = 700 + i * 160;
            return [
                { type: 'circle' as const, x: 112, y: y + 14, w: 18, h: 18, fill: 'muted' },
                { type: 'text' as const, x: 152, y, w: 400, h: 120, text: ['依赖记忆与手工搬运，重复劳动多。', '沟通链路长，信息容易在传递中失真。', '起步成本高，小团队很难坚持。'][i], fontSize: 30, fill: 'muted', lineHeight: 1.45 },
                { type: 'circle' as const, x: 694, y: y + 14, w: 18, h: 18, fill: 'accent' },
                { type: 'text' as const, x: 734, y, w: 400, h: 120, text: ['模板化复用，一次设置长期生效。', '单一数据源，所有人看到同一版本。', '开箱即用，当天就能出结果。'][i], fontSize: 30, fill: 'ink', lineHeight: 1.45 }
            ];
        }),
        { type: 'circle', x: 551, y: 790, w: 140, h: 140, fill: 'accent' },
        { type: 'text', x: 551, y: 836, w: 140, h: 60, text: 'VS', fontSize: 48, fontWeight: 900, align: 'center', fill: '#ffffff' },
        { type: 'rect', x: 70, y: 1330, w: 1102, h: 260, fill: 'accent', radius: 40 },
        { type: 'text', x: 110, y: 1404, w: 1022, h: 70, text: '结论：轻量做法更快，也更省心', fontSize: 44, fontWeight: 700, align: 'center', fill: '#ffffff' },
        { type: 'text', x: 110, y: 1482, w: 1022, h: 60, text: '把复杂留给系统，把简单留给使用者', fontSize: 30, align: 'center', fill: '#ffffff', opacity: 0.82 }
    ]
};

/* ========================================================================
 * 3. 电商限时促销主图（1:1 · 1080×1080）
 * ===================================================================== */
const promo: VectorTemplate = {
    id: 'v-social-promo', no: 'V03', name: '限时促销主图', en: 'Flash Sale',
    desc: '爆炸星形价签 + 折后大数字 + 活动角标，电商方图里最抓眼的一张。',
    tags: ['电商', '促销', '1:1', '方图'],
    group: 'social', w: 1080, h: 1080,
    palettes: [P.sunset, P.cobalt, P.neon, P.blush],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1080, h: 1080, fill: 'bg' },
        { type: 'text', x: 80, y: 86, w: 700, h: 90, text: '限时特惠', fontSize: 64, fontWeight: 700, fill: 'ink' },
        { type: 'star', x: 300, y: 210, w: 500, h: 500, fill: 'accent', shapeParams: { points: 14, inner: 64 } },
        { type: 'text', x: 300, y: 336, w: 500, h: 90, text: '全场', fontSize: 72, fontWeight: 700, align: 'center', fill: '#ffffff' },
        { type: 'text', x: 300, y: 424, w: 500, h: 130, text: '5 折', fontSize: 104, fontWeight: 900, align: 'center', fill: '#ffffff' },
        { type: 'rect', x: 820, y: 60, w: 200, h: 72, fill: 'accent2', radius: 12, rotation: -12 },
        { type: 'text', x: 820, y: 78, w: 200, h: 48, text: '限时 3 天', fontSize: 26, fontWeight: 700, align: 'center', fill: 'ink' },
        { type: 'text', x: 80, y: 686, w: 920, h: 215, text: '¥ 99', fontSize: 170, fontWeight: 900, fill: 'ink' },
        { type: 'text', x: 80, y: 916, w: 800, h: 60, text: '全场满 300 减 60 · 会员再享 9 折', fontSize: 32, fill: 'muted' },
        { type: 'rect', x: 80, y: 984, w: 360, h: 84, fill: 'ink', radius: 42 },
        { type: 'text', x: 80, y: 1008, w: 360, h: 48, text: '立即抢购', fontSize: 32, fontWeight: 700, align: 'center', fill: '#ffffff' }
    ]
};

/* ========================================================================
 * 4. 社群扫码 / 裂变邀请卡（1:1 · 1080×1080）
 * ===================================================================== */
const qrCard: VectorTemplate = {
    id: 'v-social-qr', no: 'V04', name: '社群扫码邀请卡', en: 'Scan & Join',
    desc: '卡片阴影 + 标题 + 内嵌可替换真二维码的扫码区 + 三步引导，裂变拉新最常用的一张。',
    tags: ['社群', '二维码', '裂变', '1:1'],
    group: 'social', w: 1080, h: 1080,
    palettes: [P.aqua, P.sage, P.cream, P.graphite],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1080, h: 1080, fill: 'bg' },
        {
            type: 'rect', x: 60, y: 90, w: 960, h: 900, fill: 'surface', radius: 48,
            shadow: { x: 0, y: 24, blur: 60, color: '#000000', opacity: 0.18 }
        },
        { type: 'text', x: 130, y: 188, w: 820, h: 100, text: '扫码进群', fontSize: 68, fontWeight: 700, align: 'center', fill: 'ink' },
        { type: 'text', x: 130, y: 300, w: 820, h: 60, text: '一起交流 · 每周三场干货直播', fontSize: 32, align: 'center', fill: 'muted' },
        { type: 'rect', x: 130, y: 386, w: 400, h: 400, fill: 'bg', radius: 24 },
        { type: 'qr', x: 160, y: 416, w: 340, h: 340, qrText: QR_DEMO_URL },
        { type: 'text', x: 130, y: 794, w: 400, h: 50, text: '长按识别二维码', fontSize: 26, align: 'center', fill: 'muted' },
        ...[0, 1, 2].map((i): VectorElementSpec => ({
            type: 'circle', x: 600, y: 390 + i * 130, w: 68, h: 68, fill: i === 0 ? 'accent' : 'accent2'
        })),
        ...[0, 1, 2].map((i): VectorElementSpec => ({
            type: 'text', x: 600, y: 406 + i * 130, w: 68, h: 44,
            text: String(i + 1), fontSize: 30, fontWeight: 700, align: 'center', fill: i === 0 ? '#ffffff' : 'ink'
        })),
        ...[0, 1, 2].map((i): VectorElementSpec => ({
            type: 'text', x: 692, y: 406 + i * 130, w: 300, h: 48,
            text: ['扫码加入社群', '提交你的问题', '每周三 20:00 直播'][i], fontSize: 32, fontWeight: 600, fill: 'ink'
        })),
        { type: 'line', x: 600, y: 826, w: 330, h: 4, fill: 'accent', lineWidth: 4, endCap: 'arrowSolid' },
        { type: 'text', x: 600, y: 866, w: 330, h: 50, text: '老带新还有专属资料包', fontSize: 26, fill: 'muted' },
        { type: 'text', x: 60, y: 1010, w: 960, h: 50, text: 'Canvas Studio · 让每一次分享都有回响', fontSize: 26, align: 'center', fill: 'muted' }
    ]
};

/* ========================================================================
 * 5. 科技发布会 / 暗夜光影封面（16:9 · 1920×1080）
 * ===================================================================== */
const techCover: VectorTemplate = {
    id: 'v-landscape-tech', no: 'V05', name: '暗夜光影发布会封面', en: 'Keynote Cover',
    desc: '深色背景 + 原生点光源 / 聚光灯氛围光效 + 衬线大字标题，发布会与产品发布首选。',
    tags: ['发布会', 'PPT', '光效', '16:9'],
    group: 'landscape', w: 1920, h: 1080,
    palettes: [P.midnight, P.cyber, P.neon, P.graphite],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1920, h: 1080, fill: 'bg' },
        { type: 'light', x: 1150, y: 60, w: 700, h: 700, lightKind: 'point', lightMood: 'cyber', lightIntensity: 90, lightFeather: 78, lightBlend: 'screen' },
        { type: 'light', x: 90, y: 520, w: 560, h: 560, lightKind: 'point', lightMood: 'moon', lightIntensity: 70, lightFeather: 82, lightBlend: 'screen' },
        { type: 'light', x: 760, y: 180, w: 320, h: 320, lightKind: 'point', lightMood: 'neon', lightIntensity: 55, lightFeather: 88, lightBlend: 'screen' },
        { type: 'circle', x: 1420, y: 180, w: 380, h: 380, fill: 'none', stroke: 'accent', strokeWidth: 2, opacity: 0.38 },
        { type: 'circle', x: 1510, y: 270, w: 200, h: 200, fill: 'none', stroke: 'accent2', strokeWidth: 2, opacity: 0.28 },
        { type: 'rect', x: 160, y: 300, w: 120, h: 10, fill: 'accent2' },
        { type: 'text', x: 160, y: 352, w: 900, h: 50, text: 'CANVAS STUDIO · 2026', fontSize: 30, fill: 'accent2', letterSpacing: 8 },
        { type: 'text', x: 160, y: 430, w: 1180, h: 320, text: '让设计回到\n纯粹的表达', fontSize: 118, fontWeight: 700, fontFamily: SERIF, lineHeight: 1.16, fill: 'ink' },
        { type: 'text', x: 160, y: 800, w: 1000, h: 60, text: '新一代原生矢量设计引擎 · 更轻 · 更快 · 更自由', fontSize: 36, fill: 'muted' },
        { type: 'line', x: 160, y: 920, w: 220, h: 4, fill: 'accent2', lineWidth: 4 },
        { type: 'text', x: 160, y: 958, w: 700, h: 50, text: '2026.12 · 上海西岸艺术中心', fontSize: 28, fill: 'muted' },
        { type: 'circle', x: 1640, y: 830, w: 160, h: 160, fill: 'accent2' },
        { type: 'text', x: 1640, y: 886, w: 160, h: 60, text: 'LIVE', fontSize: 36, fontWeight: 900, align: 'center', fill: 'ink' }
    ]
};

/* ========================================================================
 * 6. 极简双栏汇报封面 & KPI 概览（16:9 · 1920×1080）
 * ===================================================================== */
const reportCover: VectorTemplate = {
    id: 'v-landscape-report', no: 'V06', name: '双栏汇报与 KPI 概览', en: 'Report & KPI',
    desc: '左侧色栏标题 + 右侧三张数据指标卡 + 迷你柱状图，一页讲清一个季度的结果。',
    tags: ['汇报', 'PPT', 'KPI', '16:9'],
    group: 'landscape', w: 1920, h: 1080,
    palettes: [P.cobalt, P.sage, P.graphite, P.sand],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1920, h: 1080, fill: 'bg' },
        { type: 'rect', x: 0, y: 0, w: 640, h: 1080, fill: 'accent' },
        { type: 'circle', x: 360, y: 0, w: 280, h: 280, fill: 'accent2', opacity: 0.35 },
        { type: 'text', x: 100, y: 290, w: 460, h: 220, text: '季度业务\n回顾与展望', fontSize: 72, fontWeight: 700, fontFamily: SERIF, lineHeight: 1.24, fill: '#ffffff' },
        { type: 'rect', x: 100, y: 560, w: 120, h: 8, fill: 'accent2', radius: 4 },
        { type: 'text', x: 100, y: 610, w: 460, h: 120, text: '增长团队 · 数据中心\n2026 年第四季度', fontSize: 30, lineHeight: 1.5, fill: '#ffffff', opacity: 0.85 },
        { type: 'text', x: 100, y: 940, w: 460, h: 50, text: 'CANVAS STUDIO', fontSize: 24, fill: '#ffffff', opacity: 0.7, letterSpacing: 6 },
        ...[0, 1, 2].map((i): VectorElementSpec => ({
            type: 'rect', x: 720 + i * 400, y: 220, w: 360, h: 320, fill: 'surface', radius: 28
        })),
        ...[0, 1, 2].map((i): VectorElementSpec => ({
            type: 'rect', x: 760 + i * 400, y: 260, w: 60, h: 8, fill: 'accent2', radius: 4
        })),
        ...['128%', '3.6 万', '92 分'].map((v, i): VectorElementSpec => ({
            type: 'text', x: 760 + i * 400, y: 300, w: 280, h: 140, text: v, fontSize: 92, fontWeight: 900, fill: 'ink'
        })),
        ...['同比增长', '新增活跃用户', '满意度评分'].map((v, i): VectorElementSpec => ({
            type: 'text', x: 760 + i * 400, y: 448, w: 280, h: 50, text: v, fontSize: 28, fill: 'muted'
        })),
        { type: 'rect', x: 720, y: 600, w: 1160, h: 380, fill: 'surface', radius: 28 },
        { type: 'text', x: 760, y: 640, w: 600, h: 50, text: '季度增长趋势', fontSize: 34, fontWeight: 700, fill: 'ink' },
        { type: 'line', x: 760, y: 940, w: 1060, h: 3, fill: 'line', lineWidth: 3 },
        ...[130, 200, 160, 250, 210].map((h, i): VectorElementSpec => ({
            type: 'rect', x: 800 + i * 170, y: 940 - h, w: 110, h, fill: i === 3 ? 'accent' : 'accent2', radius: 8
        })),
        ...['1 月', '2 月', '3 月', '4 月', '5 月'].map((v, i): VectorElementSpec => ({
            type: 'text', x: 800 + i * 170, y: 950, w: 110, h: 40, text: v, fontSize: 22, align: 'center', fill: 'muted'
        }))
    ]
};

/* ========================================================================
 * 7. 公众号 / 文章横版首图（2.35:1 · 900×383）
 * ===================================================================== */
const heroBanner: VectorTemplate = {
    id: 'v-landscape-hero', no: 'V07', name: '公众号横版首图', en: 'Article Hero',
    desc: '大标题 + 关键词高亮色块 + 装饰几何元素，公众号头图与文章封面一稿通用。',
    tags: ['公众号', '头图', '横幅'],
    group: 'landscape', w: 900, h: 383,
    palettes: [P.cream, P.cobalt, P.midnight, P.sage],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 900, h: 383, fill: 'bg' },
        { type: 'rect', x: 0, y: 0, w: 900, h: 10, fill: 'accent2' },
        { type: 'circle', x: 690, y: 52, w: 180, h: 180, fill: 'none', stroke: 'accent', strokeWidth: 2, opacity: 0.45 },
        { type: 'circle', x: 846, y: 118, w: 44, h: 44, fill: 'accent' },
        { type: 'triangle', x: 736, y: 196, w: 116, h: 116, fill: 'accent2', opacity: 0.9 },
        { type: 'text', x: 56, y: 96, w: 560, h: 150, text: '设计进入\n矢量时代', fontSize: 60, fontWeight: 700, fontFamily: SERIF, lineHeight: 1.2, fill: 'ink' },
        { type: 'rect', x: 56, y: 264, w: 132, h: 46, fill: 'accent2', radius: 8 },
        { type: 'text', x: 56, y: 275, w: 132, h: 36, text: '原生矢量', fontSize: 24, fontWeight: 600, align: 'center', fill: 'ink' },
        { type: 'rect', x: 200, y: 264, w: 122, h: 46, fill: 'surface', radius: 8 },
        { type: 'text', x: 200, y: 275, w: 122, h: 36, text: '离线优先', fontSize: 24, align: 'center', fill: 'muted' },
        { type: 'text', x: 56, y: 330, w: 420, h: 36, text: 'Canvas Studio · 2026', fontSize: 20, fill: 'muted' }
    ]
};

/* ========================================================================
 * 8. 三步 / 四步商业流程图（16:9 · 1920×1080）
 * ===================================================================== */
const flowChart: VectorTemplate = {
    id: 'v-infographic-flow', no: 'V08', name: '商业流程图', en: 'Process Flow',
    desc: '圆角节点卡 + 原生箭头连线 + 编号说明，四步流程一页讲完，适合方案与提案。',
    tags: ['流程图', '信息图', '16:9'],
    group: 'infographic', w: 1920, h: 1080,
    palettes: [P.graphite, P.cobalt, P.olive, P.rose],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1920, h: 1080, fill: 'bg' },
        { type: 'text', x: 120, y: 86, w: 1000, h: 90, text: '四步完成一次高效协作', fontSize: 64, fontWeight: 700, fontFamily: SERIF, fill: 'ink' },
        { type: 'text', x: 120, y: 190, w: 1000, h: 50, text: '从想法到交付的标准流程', fontSize: 30, fill: 'muted' },
        ...[0, 1, 2, 3].map((i): VectorElementSpec => ({
            type: 'rect', x: 120 + i * 470, y: 340, w: 340, h: 300, fill: 'surface', radius: 32
        })),
        ...[0, 1, 2, 3].map((i): VectorElementSpec => ({
            type: 'circle', x: 160 + i * 470, y: 380, w: 84, h: 84, fill: 'accent'
        })),
        ...[0, 1, 2, 3].map((i): VectorElementSpec => ({
            type: 'text', x: 160 + i * 470, y: 404, w: 84, h: 48, text: '0' + (i + 1), fontSize: 38, fontWeight: 700, align: 'center', fill: '#ffffff'
        })),
        ...['需求梳理', '方案设计', '评审对齐', '交付上线'].map((v, i): VectorElementSpec => ({
            type: 'text', x: 160 + i * 470, y: 500, w: 270, h: 70, text: v, fontSize: 40, fontWeight: 700, fill: 'ink'
        })),
        ...['对齐目标与边界', '给出可落地的方向', '一次过稿确认要点', '按规范交付并复盘'].map((v, i): VectorElementSpec => ({
            type: 'text', x: 160 + i * 470, y: 570, w: 270, h: 60, text: v, fontSize: 26, fill: 'muted'
        })),
        ...[0, 1, 2].map((i): VectorElementSpec => ({
            type: 'line', x: 490 + i * 470, y: 486, w: 70, h: 4, fill: 'accent', lineWidth: 4, endCap: 'arrowSolid'
        })),
        { type: 'rect', x: 120, y: 740, w: 1680, h: 210, fill: 'surface', radius: 32 },
        { type: 'rect', x: 120, y: 740, w: 12, h: 210, fill: 'accent2' },
        { type: 'text', x: 180, y: 790, w: 400, h: 50, text: '小贴士', fontSize: 32, fontWeight: 700, fill: 'ink' },
        { type: 'text', x: 180, y: 852, w: 1560, h: 70, text: '每一步都留下可追溯的文档：需求用清单、方案用缩略图对比、评审用批注、交付用验收表，协作效率提升一倍。', fontSize: 28, fill: 'muted', lineHeight: 1.4 },
        { type: 'text', x: 120, y: 990, w: 1680, h: 40, text: 'Canvas Studio · 流程模板', fontSize: 22, fill: 'muted' }
    ]
};

/* ========================================================================
 * 9. 四象限 / 矩阵分析图（1:1 · 1080×1080）
 * ===================================================================== */
const matrix: VectorTemplate = {
    id: 'v-infographic-matrix', no: 'V09', name: '四象限矩阵图', en: 'Matrix 2×2',
    desc: '带箭头的坐标轴 + 象限标签 + 卡片内容，把「该先做什么」讲得一目了然。',
    tags: ['矩阵', '信息图', '1:1'],
    group: 'infographic', w: 1080, h: 1080,
    palettes: [P.indigo, P.sage, P.cream, P.blush],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1080, h: 1080, fill: 'bg' },
        { type: 'text', x: 80, y: 64, w: 920, h: 90, text: '四象限分析框架', fontSize: 58, fontWeight: 700, fontFamily: SERIF, align: 'center', fill: 'ink' },
        { type: 'text', x: 80, y: 156, w: 920, h: 50, text: '按影响力与成本，快速排定优先级', fontSize: 28, align: 'center', fill: 'muted' },
        { type: 'line', x: 200, y: 560, w: 780, h: 3, fill: 'line', lineWidth: 3, endCap: 'arrowSolid' },
        { type: 'rect', x: 579, y: 220, w: 3, h: 660, fill: 'line' },
        { type: 'triangle', x: 566, y: 182, w: 30, h: 36, fill: 'line', shapeParams: { apex: 50 } },
        { type: 'triangle', x: 968, y: 546, w: 36, h: 30, fill: 'line', rotation: 90, shapeParams: { apex: 50 } },
        ...([[240, 250], [620, 250], [240, 610], [620, 610]] as [number, number][]).map(([x, y]): VectorElementSpec => ({
            type: 'rect', x, y, w: 320, h: 250, fill: 'surface', radius: 26
        })),
        ...[
            ['优先投入', '高影响 · 低成本', 'accent'],
            ['重点攻坚', '高影响 · 高成本', 'accent2'],
            ['顺手处理', '低影响 · 低成本', 'muted'],
            ['暂缓观察', '低影响 · 高成本', 'muted']
        ].map(([t, , c], i): VectorElementSpec => ({
            type: 'text', x: 240 + (i % 2) * 380, y: 292 + Math.floor(i / 2) * 360, w: 320, h: 56,
            text: t, fontSize: 38, fontWeight: 700, align: 'center', fill: c === 'muted' ? 'ink' : 'accent'
        })),
        ...[
            ['高影响 · 低成本', '快速见效的甜点区'],
            ['高影响 · 高成本', '值得投入的主战场'],
            ['低影响 · 低成本', '顺手就能做完的小事'],
            ['低影响 · 高成本', '暂时观望，别硬上']
        ].map(([t], i): VectorElementSpec => ({
            type: 'text', x: 260 + (i % 2) * 380, y: 360 + Math.floor(i / 2) * 360, w: 280, h: 44,
            text: t, fontSize: 24, align: 'center', fill: 'muted'
        })),
        ...[
            ['高效杠杆', '值得重点投入'],
            ['战略项目', '排进年度计划'],
            ['顺手完成', '批量处理即可'],
            ['暂缓观察', '等资源成熟']
        ].map(([t], i): VectorElementSpec => ({
            type: 'text', x: 260 + (i % 2) * 380, y: 406 + Math.floor(i / 2) * 360, w: 280, h: 44,
            text: t, fontSize: 26, fontWeight: 600, align: 'center', fill: 'ink'
        })),
        { type: 'text', x: 170, y: 902, w: 200, h: 44, text: '影响力 ↑', fontSize: 26, fill: 'muted' },
        { type: 'text', x: 880, y: 902, w: 160, h: 44, text: '成本 →', fontSize: 26, align: 'right', fill: 'muted' },
        { type: 'text', x: 80, y: 990, w: 920, h: 44, text: 'Canvas Studio · 矩阵模板', fontSize: 22, align: 'center', fill: 'muted' }
    ]
};

/* ========================================================================
 * 10. 现代极简名片（1050×600）
 * ===================================================================== */
const businessCard: VectorTemplate = {
    id: 'v-print-card', no: 'V10', name: '现代极简名片', en: 'Business Card',
    desc: '左侧色块 + 姓名职衔 + 联系方式 + 真二维码占位，打印与电子名片通用。',
    tags: ['名片', '印刷', '商务'],
    group: 'print', w: 1050, h: 600,
    palettes: [P.graphite, P.midnight, P.sage, P.rose],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1050, h: 600, fill: 'bg' },
        { type: 'rect', x: 0, y: 0, w: 400, h: 600, fill: 'accent' },
        { type: 'circle', x: 70, y: 64, w: 110, h: 110, fill: 'accent2', opacity: 0.92 },
        { type: 'circle', x: 250, y: 392, w: 180, h: 180, fill: 'accent2', opacity: 0.22 },
        { type: 'text', x: 70, y: 226, w: 280, h: 90, text: '张思远', fontSize: 58, fontWeight: 700, fontFamily: SERIF, fill: '#ffffff' },
        { type: 'text', x: 70, y: 320, w: 280, h: 50, text: '产品设计负责人', fontSize: 28, fill: '#ffffff', opacity: 0.88 },
        { type: 'text', x: 70, y: 400, w: 280, h: 50, text: 'CANVAS STUDIO', fontSize: 22, fill: '#ffffff', opacity: 0.72, letterSpacing: 4 },
        { type: 'text', x: 470, y: 186, w: 420, h: 50, text: '+86 138 0000 0000', fontSize: 28, fill: 'ink' },
        { type: 'text', x: 470, y: 252, w: 420, h: 50, text: 'hi@canvas.studio', fontSize: 28, fill: 'ink' },
        { type: 'text', x: 470, y: 318, w: 420, h: 50, text: '上海市杨浦区创智天地 5 号楼', fontSize: 24, fill: 'muted' },
        { type: 'line', x: 470, y: 398, w: 300, h: 2, fill: 'line', lineWidth: 2 },
        { type: 'text', x: 470, y: 440, w: 420, h: 50, text: 'canvas.studio', fontSize: 28, fontWeight: 700, fill: 'accent' },
        { type: 'rect', x: 830, y: 140, w: 170, h: 170, fill: 'surface', radius: 18 },
        { type: 'qr', x: 842, y: 152, w: 146, h: 146, qrText: QR_DEMO_URL },
        { type: 'text', x: 790, y: 326, w: 250, h: 44, text: '扫码添加我', fontSize: 22, align: 'center', fill: 'muted' }
    ]
};

/* ========================================================================
 * 11. A4 精致价目表 / 菜单（1240×1754）
 * ===================================================================== */
const priceList: VectorTemplate = {
    id: 'v-print-price', no: 'V11', name: 'A4 精致价目表', en: 'A4 Price List',
    desc: '分栏对齐线 + 价格右对齐列表，A4 打印即用，价目表 / 菜单 / 日程表都能套。',
    tags: ['价目表', 'A4', '印刷', '菜单'],
    group: 'print', w: 1240, h: 1754,
    palettes: [P.cream, P.sand, P.midnight, P.sage],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1240, h: 1754, fill: 'bg' },
        { type: 'rect', x: 0, y: 0, w: 1240, h: 340, fill: 'accent' },
        { type: 'circle', x: 900, y: 0, w: 340, h: 340, fill: 'accent2', opacity: 0.3 },
        { type: 'text', x: 90, y: 108, w: 800, h: 110, text: '价目表', fontSize: 84, fontWeight: 700, fontFamily: SERIF, fill: '#ffffff' },
        { type: 'text', x: 90, y: 228, w: 800, h: 60, text: '2026 春季版 · 适用全部渠道', fontSize: 32, fill: '#ffffff', opacity: 0.82 },
        { type: 'text', x: 840, y: 140, w: 310, h: 60, text: 'PRICE LIST', fontSize: 30, align: 'right', fill: '#ffffff', opacity: 0.72, letterSpacing: 5 },
        { type: 'text', x: 90, y: 420, w: 500, h: 60, text: '基础设计服务', fontSize: 40, fontWeight: 700, fill: 'ink' },
        { type: 'line', x: 90, y: 494, w: 1060, h: 2, fill: 'line', lineWidth: 2 },
        priceTable([
            ['单张海报设计', '¥ 680 起'],
            ['社媒内容包（6 张）', '¥ 2,280 起'],
            ['小红书笔记封面', '¥ 480 起'],
            ['电商主图（5 张）', '¥ 1,880 起']
        ], 494),
        { type: 'text', x: 90, y: 910, w: 500, h: 60, text: '品牌与印刷', fontSize: 40, fontWeight: 700, fill: 'ink' },
        { type: 'line', x: 90, y: 984, w: 1060, h: 2, fill: 'line', lineWidth: 2 },
        priceTable([
            ['品牌视觉识别', '¥ 12,800 起'],
            ['名片 / 信纸印刷', '¥ 480 起'],
            ['画册与折页设计', '¥ 6,800 起'],
            ['包装展开图', '¥ 4,200 起']
        ], 984),
        { type: 'text', x: 90, y: 1400, w: 500, h: 60, text: '增值服务', fontSize: 40, fontWeight: 700, fill: 'ink' },
        { type: 'line', x: 90, y: 1474, w: 1060, h: 2, fill: 'line', lineWidth: 2 },
        priceTable([
            ['加急交付（48 小时）', '¥ 600 起'],
            ['模板与源文件交付', '¥ 380 起']
        ], 1474),
        { type: 'line', x: 90, y: 1690, w: 1060, h: 2, fill: 'line', lineWidth: 2 },
        { type: 'text', x: 90, y: 1706, w: 900, h: 40, text: '有效期至 2026 年 6 月 30 日 · 最终解释权归本工作室所有', fontSize: 22, fill: 'muted' }
    ]
};

/* ========================================================================
 * 12. 竖版精致邀请函（1240×1754）
 * ===================================================================== */
const invitation: VectorTemplate = {
    id: 'v-print-invite', no: 'V12', name: '竖版精致邀请函', en: 'Invitation',
    desc: '双层描边 + 居中标题 + 时间地点 + 真二维码报名区，发布会与年会都能直接用。',
    tags: ['邀请函', 'A4', '印刷', '活动'],
    group: 'print', w: 1240, h: 1754,
    palettes: [P.cream, P.sand, P.midnight, P.violet],
    elements: [
        { type: 'rect', x: 0, y: 0, w: 1240, h: 1754, fill: 'bg' },
        { type: 'rect', x: 60, y: 60, w: 1120, h: 1634, fill: 'none', stroke: 'accent', strokeWidth: 3 },
        { type: 'rect', x: 82, y: 82, w: 1076, h: 1590, fill: 'none', stroke: 'line', strokeWidth: 1 },
        { type: 'text', x: 120, y: 250, w: 1000, h: 60, text: '诚 邀', fontSize: 42, align: 'center', fill: 'muted', letterSpacing: 12 },
        { type: 'text', x: 120, y: 336, w: 1000, h: 150, text: '年度产品发布会', fontSize: 86, fontWeight: 700, fontFamily: SERIF, align: 'center', fill: 'ink' },
        { type: 'rect', x: 520, y: 522, w: 200, h: 4, fill: 'accent2' },
        { type: 'text', x: 200, y: 592, w: 840, h: 60, text: '时间：2026 年 3 月 18 日 14:00', fontSize: 32, align: 'center', fill: 'ink' },
        { type: 'text', x: 200, y: 672, w: 840, h: 60, text: '地点：上海市杨浦区创智天地 5 号楼 3F', fontSize: 32, align: 'center', fill: 'ink' },
        { type: 'text', x: 200, y: 752, w: 840, h: 60, text: '敬候您的光临', fontSize: 28, align: 'center', fill: 'muted' },
        { type: 'triangle', x: 540, y: 876, w: 160, h: 160, fill: 'accent2', opacity: 0.38 },
        { type: 'text', x: 200, y: 1104, w: 840, h: 60, text: '主办方：Canvas Studio 设计团队', fontSize: 30, align: 'center', fill: 'ink' },
        { type: 'text', x: 200, y: 1184, w: 840, h: 60, text: '回复至 hi@canvas.studio 确认出席', fontSize: 26, align: 'center', fill: 'muted' },
        { type: 'rect', x: 490, y: 1296, w: 260, h: 260, fill: 'surface', radius: 20 },
        { type: 'qr', x: 510, y: 1316, w: 220, h: 220, qrText: QR_DEMO_URL },
        { type: 'text', x: 380, y: 1580, w: 480, h: 44, text: '扫码报名', fontSize: 24, align: 'center', fill: 'muted' }
    ]
};

export const VECTOR_TEMPLATES: VectorTemplate[] = [
    checklist, compare, promo, qrCard,
    techCover, reportCover, heroBanner,
    flowChart, matrix,
    businessCard, priceList, invitation,
    ...VECTOR_TEMPLATES_EXTRA
];
