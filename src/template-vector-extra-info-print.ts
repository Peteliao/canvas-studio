/* 高设计感原生矢量模板 · 信息图与印刷物料 */
import { QR_DEMO_URL } from './qr-core';
import type { VectorTemplate } from './template-core';
import type { El } from './template-vector-kit';
import {
    DISPLAY, FRAUNCES, GROTESK, KAI, SERIF,
    arc, barcode, circle, cornerMarks, diamond, dotMatrix, line,
    orbit, pal, perforation, polyline, rect, ring, star, text, triangle, vline
} from './template-vector-kit';

/* ========================================================================
 * V26 环形仪表 · 年度复盘（1:1 · 1080×1080）
 * ===================================================================== */
const ringsReport: VectorTemplate = {
    id: 'v-infographic-rings', no: 'V26', name: '环形仪表 · 年度复盘', en: 'Ring Metrics',
    desc: '四层同心进度环、指标图例卡与四格 KPI，一页收拢全年数据，复盘汇报的高级图表版式。',
    tags: ['环形图', '年度复盘', '仪表盘', '1:1'],
    group: 'infographic', w: 1080, h: 1080,
    palettes: [
        pal('midnight', '极夜蓝', '#0c1220', '#141d33', '#4f8cff', '#f5b74a', '#eef3ff', '#7f8cab', '#1f2c4a'),
        pal('paper', '纸白图表', '#f3f1ec', '#ffffff', '#2f5d4a', '#e5844a', '#1c2420', '#757d76', '#dedbd3'),
        pal('violet', '紫调数据', '#f2eefb', '#ffffff', '#6c4fd6', '#f08a5d', '#1f1738', '#756d91', '#e0d8f4')
    ],
    elements: [
        rect(0, 0, 1080, 1080, 'bg'),
        ...dotMatrix(40, 40, 22, 22, 46, 46, 'line', 2, { opacity: 0.55 }),
        // 页眉
        text(60, 44, 640, 64, '年度数据复盘', 50, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(60, 108, 640, 30, '2026 · ANNUAL REVIEW / 关键指标总览', 20, 'muted', { letterSpacing: 3, fontFamily: GROTESK }),
        rect(812, 54, 208, 42, 'surface', { radius: 21, stroke: 'line', strokeWidth: 1.5 }),
        circle(836, 69, 12, 'accent'),
        text(856, 63, 150, 26, 'LIVE REPORT', 17, 'ink', { letterSpacing: 3, fontFamily: GROTESK, fontWeight: 700 }),
        line(60, 148, 1020, 'line', 1.5),

        // 四层同心环
        ring(350, 540, 250, 'line', 22),
        ring(350, 540, 205, 'line', 18),
        ring(350, 540, 160, 'line', 16),
        ring(350, 540, 118, 'line', 14),
        ...arc(350, 540, 250, 0, 324, 'accent', 22),
        ...arc(350, 540, 205, 0, 296, 'accent2', 18),
        ...arc(350, 540, 160, 0, 245, 'accent', 16, { opacity: 0.78 }),
        ...arc(350, 540, 118, 0, 209, 'accent2', 14, { opacity: 0.85 }),
        circle(343, 283, 14, 'accent'),
        circle(343, 328, 12, 'accent2'),
        circle(343, 373, 10, 'accent'),
        circle(343, 415, 10, 'accent2'),
        text(240, 462, 220, 114, '92', 88, 'ink', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        text(240, 580, 220, 30, '综合达成', 22, 'muted', { align: 'center', letterSpacing: 2 }),
        text(240, 614, 220, 24, 'SCORE / 100', 15, 'accent', { align: 'center', letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        ...dotMatrix(636, 800, 5, 4, 26, 26, 'accent2', 4, { opacity: 0.5 }),

        // 右侧指标卡
        rect(640, 196, 380, 560, 'surface', { radius: 22, stroke: 'line', strokeWidth: 1.5 }),
        text(670, 222, 300, 38, '指标完成度', 28, 'ink', { fontWeight: 700 }),
        text(670, 264, 300, 24, 'METRICS / 2026', 15, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        line(670, 296, 320, 'line', 1.5),
        ...[
            ['营收目标', '年度计划完成率', '90%', 'accent'],
            ['用户增长', '新增活跃用户', '82%', 'accent2'],
            ['内容产出', '季度内容目标', '68%', 'accent'],
            ['客户满意', '回访满意度', '58%', 'accent2']
        ].flatMap(([label, desc, pct, color], i): El[] => {
            const y = 328 + i * 104;
            return [
                circle(678, y + 12, 14, String(color)),
                text(704, y - 2, 180, 32, String(label), 24, 'ink', { fontWeight: 600 }),
                text(704, y + 38, 200, 26, String(desc), 17, 'muted'),
                text(860, y - 6, 130, 48, String(pct), 38, 'ink', { align: 'right', fontFamily: GROTESK, fontWeight: 700 }),
                line(670, y + 82, 320, 'line', 1, { opacity: 0.85 })
            ];
        }),

        // 底部 KPI 四格
        ...[
            ['24.6%', '年度营收增长', 'accent'],
            ['4.8 / 5', '客户综合评分', 'accent2'],
            ['12.6k', '新增活跃用户', 'accent'],
            ['96%', '年度续约率', 'accent2']
        ].flatMap(([value, label, color], i): El[] => {
            const x = 60 + i * 242;
            return [
                rect(x, 870, 224, 138, 'surface', { radius: 18, stroke: 'line', strokeWidth: 1.5 }),
                rect(x + 22, 890, 36, 5, String(color), { radius: 2.5 }),
                text(x + 22, 908, 182, 46, String(value), 34, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x + 22, 962, 182, 28, String(label), 17, 'muted', { letterSpacing: 1 })
            ];
        }),
        text(60, 1028, 600, 26, 'DATA REVIEW · 2026 ANNUAL', 16, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        text(820, 1028, 200, 26, '01 / 04', 16, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V27 里程碑 · 时间轴（16:9 · 1920×1080）
 * ===================================================================== */
const timeline: VectorTemplate = {
    id: 'v-infographic-timeline', no: 'V27', name: '里程碑 · 时间轴', en: 'Milestone Timeline',
    desc: '一条主轴线串联六个交错里程碑卡片，编号、阶段与说明层次清楚，适合年度规划与项目复盘。',
    tags: ['时间轴', '里程碑', '路线图', '16:9'],
    group: 'infographic', w: 1920, h: 1080,
    palettes: [
        pal('warm', '暖沙时间', '#f3eee4', '#fffdf8', '#b35c37', '#2c4a3b', '#221d17', '#7d7468', '#ddd3c3'),
        pal('noirgold', '午夜金线', '#12141a', '#1b1e27', '#e3b55a', '#6ea8ff', '#eef1f7', '#8b93a7', '#2a2f3c'),
        pal('mint', '薄荷计划', '#eaf2ee', '#ffffff', '#2f7d62', '#e07a5f', '#14251f', '#6e817a', '#d2e2dc')
    ],
    elements: [
        rect(0, 0, 1920, 1080, 'bg'),
        ...dotMatrix(90, 70, 28, 1, 64, 0, 'line', 2.5, { opacity: 0.7 }),
        text(120, 68, 700, 32, 'ROADMAP 2026', 22, 'accent', { letterSpacing: 8, fontFamily: GROTESK, fontWeight: 700 }),
        text(120, 110, 1200, 84, '从 0 到 1 的六个里程碑', 64, 'ink', { fontFamily: SERIF, fontWeight: 700, letterSpacing: 2 }),
        text(120, 202, 1100, 34, '每个阶段只抓一个关键目标，用小步验证替代一次性押注。', 25, 'muted', { letterSpacing: 1 }),
        text(1540, 74, 260, 124, '06', 108, 'accent', { align: 'right', fontFamily: GROTESK, fontWeight: 700, lineHeight: 1.05 }),
        text(1540, 202, 260, 28, 'MILESTONES / 6 STEPS', 16, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(120, 250, 1680, 'line', 1.5),

        // 主轴线
        line(120, 540, 1680, 'ink', 3, { endCap: 'arrowSolid' }),
        ...perforation(140, 540, 1620, 28, 4, 'ink', false, { opacity: 0.28 }),

        ...[
            ['01', '需求洞察', '走进真实场景，\n记录 30 个关键痛点。', '2026 · Q1', 'accent'],
            ['02', '方案定义', '收敛核心问题，\n画出第一版路线图。', '2026 · Q1', 'accent2'],
            ['03', '原型验证', '两周做出可用原型，\n完成 12 场用户访谈。', '2026 · Q2', 'accent'],
            ['04', '小范围试点', '选择一个场景落地，\n跑通完整业务闭环。', '2026 · Q3', 'accent2'],
            ['05', '规模化推广', '沉淀方法与应用模板，\n覆盖更多团队。', '2026 · Q3', 'accent'],
            ['06', '复盘与迭代', '用数据复盘结果，\n开启下一轮增长。', '2026 · Q4', 'accent2']
        ].flatMap(([no, title, desc, phase, color], i): El[] => {
            const cx = 220 + i * 296;
            const top = i % 2 === 0;
            const y = top ? 286 : 566;
            const x = cx - 128;
            const card: El[] = [
                rect(x, y, 256, 230, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5, shadow: { x: 0, y: 10, blur: 24, color: '#000000', opacity: 0.08 } }),
                rect(x, y, 256, 6, String(color), { radius: 3 }),
                circle(x + 22, y + 22, 42, String(color), { opacity: 0.16 }),
                text(x + 22, y + 30, 42, 28, String(no), 18, String(color), { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
                text(x + 78, y + 28, 160, 26, String(phase), 16, 'muted', { letterSpacing: 2, fontFamily: GROTESK }),
                text(x + 22, y + 78, 212, 40, String(title), 27, 'ink', { fontWeight: 700 }),
                text(x + 22, y + 120, 212, 62, String(desc), 18.5, 'muted', { lineHeight: 1.45 }),
                rect(x + 22, y + 190, 212, 28, 'none', { radius: 14, stroke: String(color), strokeWidth: 1.2, opacity: 0.75 }),
                text(x + 22, y + 194, 212, 22, ['洞察', '定义', '验证', '试点', '推广', '迭代'][i] + ' / MILESTONE ' + no, 13, String(color), { align: 'center', letterSpacing: 2 })
            ];
            const connector = top
                ? vline(cx - 1, 516, 24, String(color), 2)
                : vline(cx - 1, 540, 26, String(color), 2);
            const node: El[] = [
                circle(cx - 11, 529, 22, 'bg'),
                ring(cx, 540, 15, String(color), 4),
                circle(cx - 4, 536, 8, String(color))
            ];
            return [...card, connector, ...node];
        }),

        // 底部进度
        ...[0, 1, 2, 3, 4, 5].map((i): El => rect(120 + i * 282, 884, 268, 10, i < 4 ? (i % 2 === 0 ? 'accent' : 'accent2') : 'line', { radius: 5 })),
        text(120, 910, 700, 30, '已完成 4 / 6 · 稳步推进中', 20, 'muted', { letterSpacing: 1 }),
        text(1320, 910, 480, 30, 'ROADMAP · 2026 / 06', 18, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(120, 964, 1680, 'line', 1.5),
        text(120, 980, 800, 26, '从洞察到规模化，每一步都留下可复用的方法。', 17, 'muted'),
        text(1420, 980, 380, 26, 'PAGE 02 / 04', 17, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V28 漏斗 · 转化路径（1:1 · 1080×1080）
 * ===================================================================== */
const funnel: VectorTemplate = {
    id: 'v-infographic-funnel', no: 'V28', name: '漏斗 · 转化路径', en: 'Conversion Funnel',
    desc: '五级阶梯漏斗配右侧转化数据列，每层标注环节、说明与人数，清晰呈现从曝光到付费的流失。',
    tags: ['漏斗', '转化', '增长', '1:1'],
    group: 'infographic', w: 1080, h: 1080,
    palettes: [
        pal('coral', '珊瑚转化', '#fbf1ec', '#ffffff', '#e4572e', '#f2a65a', '#2a1810', '#8a6a5a', '#f0dcd1'),
        pal('navy', '深蓝漏斗', '#0b1626', '#122238', '#38bdf8', '#818cf8', '#eaf4ff', '#8299b5', '#1c3350'),
        pal('forest', '森林阶梯', '#eef3e8', '#ffffff', '#3f6b46', '#b7c98a', '#1b2a1d', '#6b7c6e', '#d8e2d0')
    ],
    elements: [
        rect(0, 0, 1080, 1080, 'bg'),
        ...dotMatrix(40, 40, 20, 20, 50, 50, 'line', 2, { opacity: 0.5 }),
        text(60, 44, 640, 64, '用户转化漏斗', 50, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(60, 108, 700, 30, '从曝光到付费的五个关键环节 / 2026 Q4', 20, 'muted', { letterSpacing: 2 }),
        ...dotMatrix(900, 56, 4, 3, 24, 24, 'accent', (c, r) => 5 + ((c + r) % 3) * 2.5, { opacity: 0.7 }),
        line(60, 148, 1020, 'line', 1.5),
        text(820, 164, 200, 24, '转化数据 / DATA', 15, 'muted', { letterSpacing: 3, fontFamily: GROTESK }),
        line(820, 190, 200, 'line', 1.5),
        vline(816, 200, 656, 'line', 1),

        ...[
            ['曝光', '广告与内容曝光', '120,000', '100%'],
            ['点击', '进入详情页了解', '48,000', '40%'],
            ['注册', '完成账号注册', '19,200', '16%'],
            ['试用', '申请体验产品', '8,400', '7%'],
            ['付费', '完成首次付费', '2,900', '2.4%']
        ].flatMap(([title, desc, count, rate], i): El[] => {
            const w = 700 - i * 120;
            const x = 430 - w / 2;
            const y = 200 + i * 136;
            const color = i % 2 === 0 ? 'accent' : 'accent2';
            return [
                rect(x, y, w, 112, 'surface', { radius: 18, stroke: color, strokeWidth: 2 }),
                rect(x, y, 14, 112, color, { radius: 7 }),
                circle(x + 22, y + 36, 40, color, { opacity: 0.16 }),
                text(x + 22, y + 46, 40, 22, '0' + (i + 1), 17, color, { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
                text(x + 80, y + 22, w - 100, 38, title, 26, 'ink', { fontWeight: 700, letterSpacing: 2 }),
                text(x + 80, y + 64, w - 100, 26, desc, 17, 'muted'),
                // 右侧数据列
                text(840, y + 18, 180, 40, count, 30, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
                text(840, y + 66, 180, 28, '占比 ' + rate, 19, color, { fontWeight: 700, letterSpacing: 1 }),
                ...(i < 4 ? [line(840, y + 116, 180, 'line', 1, { opacity: 0.75 })] : [])
            ];
        }),

        // 底部结论
        rect(60, 890, 960, 108, 'surface', { radius: 18, stroke: 'line', strokeWidth: 1.5 }),
        ...[
            ['最大流失点', '注册 → 试用（-56%）'],
            ['优化预期', '整体转化率 +38%'],
            ['高价值用户', '占付费用户 41%']
        ].flatMap(([label, value], i): El[] => {
            const x = 84 + i * 316;
            return [
                text(x, 908, 280, 26, label, 17, 'muted', { letterSpacing: 2 }),
                text(x, 940, 290, 34, value, 23, 'ink', { fontWeight: 700 }),
                ...(i < 2 ? [vline(x + 296, 912, 62, 'line', 1.5)] : [])
            ];
        }),
        text(60, 1028, 600, 26, 'CONVERSION FUNNEL · 2026', 16, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        text(820, 1028, 200, 26, '03 / 04', 16, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V29 金字塔 · 层级模型（1:1 · 1080×1080）
 * ===================================================================== */
const pyramid: VectorTemplate = {
    id: 'v-infographic-pyramid', no: 'V29', name: '金字塔 · 层级模型', en: 'Pyramid Model',
    desc: '四层渐变金字塔叠合右侧说明卡片，自下而上拆解工具、方法、能力与价值，结构清晰。',
    tags: ['金字塔', '层级', '模型', '1:1'],
    group: 'infographic', w: 1080, h: 1080,
    palettes: [
        pal('navy', '经典藏蓝', '#eef2f8', '#ffffff', '#2b4fd6', '#f0b44a', '#121b33', '#6b7693', '#d9e1ef'),
        pal('wine', '酒红金', '#f7efec', '#ffffff', '#8f2f3f', '#d8a657', '#2b1419', '#8c7076', '#ead9d5'),
        pal('pine', '墨绿', '#edf2ec', '#ffffff', '#2f5d4a', '#d49a5b', '#16251d', '#6d7e73', '#d6e2d8')
    ],
    elements: [
        rect(0, 0, 1080, 1080, 'bg'),
        ...dotMatrix(40, 40, 21, 21, 50, 50, 'line', 2, { opacity: 0.5 }),
        text(60, 40, 700, 64, '能力金字塔模型', 50, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(60, 104, 760, 30, '从底层工具到顶层价值，搭建可复用的能力结构', 20, 'muted', { letterSpacing: 2 }),
        line(60, 146, 1020, 'line', 1.5),

        // 金字塔（同顶点递减三角叠合出色块层级）
        triangle(70, 250, 520, 520, 'accent', 50, { opacity: 0.24 }),
        triangle(135, 250, 390, 390, 'accent', 50, { opacity: 0.46 }),
        triangle(200, 250, 260, 260, 'accent', 50, { opacity: 0.7 }),
        triangle(265, 250, 130, 130, 'accent2', 50),
        triangle(70, 250, 520, 520, 'none', 50, { stroke: 'accent', strokeWidth: 2 }),
        line(265, 380, 130, 'accent', 1.5, { opacity: 0.8 }),
        line(200, 510, 260, 'accent', 1.5, { opacity: 0.8 }),
        line(135, 640, 390, 'accent', 1.5, { opacity: 0.8 }),
        text(300, 356, 60, 26, '01', 18, 'ink', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        text(300, 488, 60, 26, '02', 18, 'ink', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        text(300, 618, 60, 26, '03', 18, 'ink', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        text(290, 750, 80, 28, '04', 20, 'ink', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        // 底部基线
        line(50, 796, 560, 'line', 2),
        text(70, 808, 220, 26, '基础', 17, 'muted', { letterSpacing: 3 }),
        text(380, 808, 180, 26, '价值 →', 17, 'muted', { align: 'right', letterSpacing: 3 }),

        // 右侧四张说明卡
        ...[
            ['01', '价值层', '我们为何而做', '明确使命与用户价值，统一方向。', 'accent2'],
            ['02', '能力层', '需要怎样的核心能力', '识别关键能力，补齐短板与长板。', 'accent'],
            ['03', '方法层', '用怎样的流程与工具', '把经验沉淀为可复制的方法论。', 'accent'],
            ['04', '工具层', '日常执行的具体工具', '选择顺手的工具，降低执行摩擦。', 'accent']
        ].flatMap(([no, title, sub, desc, color], i): El[] => {
            const y = 259 + i * 130;
            const centers = [315, 445, 575, 705];
            const edge = 330 + (centers[i] - 250) / 2;
            return [
                line(edge + 10, centers[i] - 1, 636 - edge - 10, 'accent2', 2, { dash: 'dashed', opacity: 0.7 }),
                circle(edge - 5, centers[i] - 5, 10, 'accent2'),
                rect(640, y, 380, 112, 'surface', { radius: 16, stroke: 'line', strokeWidth: 1.5 }),
                rect(640, y, 8, 112, String(color), { radius: 4 }),
                text(668, y + 16, 60, 24, String(no), 17, String(color), { fontFamily: GROTESK, fontWeight: 700 }),
                text(668, y + 40, 220, 38, String(title), 27, 'ink', { fontWeight: 700 }),
                text(888, y + 20, 116, 24, String(sub), 15, 'muted', { align: 'right' }),
                text(668, y + 80, 330, 26, String(desc), 17, 'muted')
            ];
        }),

        // 底部三格数据
        line(60, 838, 1020, 'line', 1.5),
        ...[
            ['4 层', '结构化拆解', '从工具到价值，层层递进'],
            ['360°', '全链路覆盖', '能力、方法与执行缺一不可'],
            ['1 页', '一张图讲清楚', '适合汇报、提案与团队对齐']
        ].flatMap(([value, label, desc], i): El[] => {
            const x = 84 + i * 320;
            return [
                text(x, 856, 240, 62, value, 48, i % 2 === 0 ? 'accent' : 'accent2', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x, 924, 240, 30, label, 20, 'ink', { fontWeight: 600, letterSpacing: 1 }),
                text(x, 958, 270, 24, desc, 15, 'muted')
            ];
        }),
        text(60, 1028, 600, 26, 'PYRAMID MODEL · 2026', 16, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        text(820, 1028, 200, 26, '04 / 04', 16, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V30 中心辐射 · 思维导图（16:9 · 1920×1080）
 * ===================================================================== */
const mindmap: VectorTemplate = {
    id: 'v-infographic-mindmap', no: 'V30', name: '中心辐射 · 思维导图', en: 'Radial Mind Map',
    desc: '中心主题向六个方向发散，折线连接六张要点卡片，适合梳理方案、拆解问题与头脑风暴。',
    tags: ['思维导图', '辐射图', '结构图', '16:9'],
    group: 'infographic', w: 1920, h: 1080,
    palettes: [
        pal('teal', '清新蓝绿', '#eef4f4', '#ffffff', '#1f8a8a', '#f2994a', '#122626', '#6b8080', '#d4e3e3'),
        pal('dark', '深色脑图', '#101720', '#18222f', '#4fd1c5', '#f6ad55', '#eaf4f7', '#8195a6', '#243242'),
        pal('sun', '暖阳思维', '#f7f2e8', '#fffdf8', '#c26a2f', '#3f6b6a', '#2a2118', '#82766a', '#e3d8c6')
    ],
    elements: [
        rect(0, 0, 1920, 1080, 'bg'),
        ...dotMatrix(100, 70, 27, 1, 64, 0, 'line', 2.5, { opacity: 0.7 }),
        text(120, 58, 700, 30, 'THINKING MAP / 2026', 20, 'accent', { letterSpacing: 8, fontFamily: GROTESK, fontWeight: 700 }),
        text(120, 92, 1000, 68, '中心辐射思维导图', 52, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(120, 166, 1000, 30, '从一个核心问题出发，拆解出六个可执行方向', 22, 'muted', { letterSpacing: 1 }),
        line(120, 204, 1680, 'line', 1.5),

        // 中心节点
        ...orbit(960, 560, 182, 12, 10, 10, 'accent2', { opacity: 0.7 }, 0, 0),
        ring(960, 560, 158, 'accent', 2, { dash: 'dashed', opacity: 0.6 }),
        ring(960, 560, 132, 'accent2', 1.5, { opacity: 0.5 }),
        circle(860, 460, 200, 'accent'),
        ring(960, 560, 78, 'bg', 1.5, { opacity: 0.55 }),
        text(860, 506, 200, 112, '核心\n主题', 44, '#ffffff', { align: 'center', fontWeight: 700, lineHeight: 1.25 }),
        text(860, 628, 200, 24, 'CORE / 01', 14, '#ffffff', { align: 'center', letterSpacing: 4, fontFamily: GROTESK, opacity: 0.85 }),

        // 六条连接折线
        ...([
            { pts: [[870, 520], [700, 300], [512, 300]] as [number, number][], color: 'accent' },
            { pts: [[800, 560], [480, 560]] as [number, number][], color: 'accent2' },
            { pts: [[870, 600], [700, 820], [512, 820]] as [number, number][], color: 'accent' },
            { pts: [[1050, 520], [1220, 300], [1408, 300]] as [number, number][], color: 'accent2' },
            { pts: [[1120, 560], [1440, 560]] as [number, number][], color: 'accent' },
            { pts: [[1050, 600], [1220, 820], [1408, 820]] as [number, number][], color: 'accent2' }
        ]).flatMap(({ pts, color }): El[] => polyline(pts, color, 4)),
        circle(504, 292, 16, 'accent'),
        circle(474, 552, 16, 'accent2'),
        circle(504, 812, 16, 'accent'),
        circle(1400, 292, 16, 'accent2'),
        circle(1430, 552, 16, 'accent'),
        circle(1400, 812, 16, 'accent2'),

        // 六张方向卡片
        ...[
            [150, 230, '01', '目标人群', '他们是谁、在哪里，\n真正需要解决什么问题。', 'accent'],
            [120, 490, '02', '核心价值', '一句话说清差异，\n让用户立刻理解收益。', 'accent2'],
            [150, 750, '03', '产品形态', '以什么载体交付，\n边界划到哪里。', 'accent'],
            [1410, 230, '04', '传播路径', '从触达到转化，\n设计三段关键路径。', 'accent2'],
            [1440, 490, '05', '资源投入', '人力、预算与时间，\n分配比例一目了然。', 'accent'],
            [1410, 750, '06', '关键指标', '用 3 个数字衡量，\n每月复盘一次。', 'accent2']
        ].flatMap(([x, y, no, title, desc, color]): El[] => {
            const xx = Number(x);
            const yy = Number(y);
            return [
                rect(xx, yy, 360, 140, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5, shadow: { x: 0, y: 10, blur: 24, color: '#000000', opacity: 0.08 } }),
                rect(xx + 20, yy + 16, 44, 26, 'none', { radius: 13, stroke: String(color), strokeWidth: 1.5 }),
                text(xx + 20, yy + 20, 44, 24, String(no), 16, String(color), { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
                text(xx + 76, yy + 12, 240, 40, String(title), 27, 'ink', { fontWeight: 700, letterSpacing: 1 }),
                text(xx + 316, yy + 16, 30, 30, '→', 22, String(color), { align: 'right' }),
                text(xx + 24, yy + 64, 314, 62, String(desc), 18.5, 'muted', { lineHeight: 1.5 })
            ];
        }),

        // 底部说明
        line(120, 940, 1680, 'line', 1.5),
        text(120, 958, 900, 30, '从中心问题出发，向外拆成 6 个可执行方向。', 21, 'ink', { letterSpacing: 1 }),
        text(1240, 958, 440, 28, 'MIND MAP · 01 / 06 DIRECTIONS', 17, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        ...cornerMarks(40, 40, 1840, 1000, 28, 'ink', 2)
    ]
};

/* ========================================================================
 * V31 数据对比 · 条形图报告（9:16 · 1080×1920）
 * ===================================================================== */
const barReport: VectorTemplate = {
    id: 'v-infographic-bars', no: 'V31', name: '数据对比 · 条形图报告', en: 'Bar Chart Report',
    desc: '顶部核心 KPI、八条渠道横向对比与环形构成图，长图版式适合小红书数据复盘与年度报告。',
    tags: ['条形图', '数据报告', '长图', '9:16'],
    group: 'infographic', w: 1080, h: 1920,
    palettes: [
        pal('blue', '报告蓝', '#f1f4f9', '#ffffff', '#2b4fd6', '#f0b44a', '#101a30', '#68748f', '#dbe2ee'),
        pal('dark', '暗夜报告', '#0d1320', '#151e30', '#5eead4', '#f6ad55', '#eaf2ff', '#8092ae', '#22304a'),
        pal('red', '杂志红', '#f6f1ea', '#fffdf9', '#c8452f', '#2c4a3b', '#1e1a16', '#7a7166', '#e3d9cb')
    ],
    elements: [
        rect(0, 0, 1080, 1920, 'bg'),
        ...dotMatrix(40, 40, 21, 37, 50, 50, 'line', 2, { opacity: 0.45 }),
        text(60, 48, 600, 30, 'DATA REPORT / 2026', 20, 'accent', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(800, 50, 220, 26, 'NO. 03 / 04', 17, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),
        text(60, 94, 960, 168, '年度内容表现\n对比报告', 62, 'ink', { fontWeight: 700, letterSpacing: 2, lineHeight: 1.26 }),
        text(60, 266, 960, 32, '8 个内容渠道 · 互动指数 · 构成与洞察', 22, 'muted', { letterSpacing: 2 }),
        line(60, 318, 1020, 'ink', 2),

        // 顶部 KPI 概览
        rect(60, 340, 960, 156, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        ...[
            ['总互动量', '128.6 万', '▲ 24.6% 同比', 'accent'],
            ['平均互动率', '6.8%', '▲ 1.2 pt 环比', 'accent2'],
            ['内容产出', '342 条', '▲ 18% 同比', 'accent']
        ].flatMap(([label, value, delta, color], i): El[] => {
            const x = 92 + i * 316;
            return [
                text(x, 362, 280, 26, String(label), 18, 'muted', { letterSpacing: 2 }),
                text(x, 392, 280, 68, String(value), 48, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x, 460, 280, 24, String(delta), 17, String(color), { fontWeight: 700, letterSpacing: 1 }),
                ...(i < 2 ? [vline(x + 288, 368, 100, 'line', 1.5)] : [])
            ];
        }),

        // 横向条形图
        rect(60, 524, 960, 756, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        text(92, 552, 600, 42, '各渠道内容互动指数', 30, 'ink', { fontWeight: 700, letterSpacing: 1 }),
        text(92, 596, 600, 26, '单位：指数 / 满分 100', 17, 'muted', { letterSpacing: 2 }),
        ...[0, 1, 2, 3].map((i): El => vline(340 + i * 125, 648, 560, 'line', 1, { opacity: 0.85 })),
        ...['25', '50', '75', '100'].map((label, i): El => text(340 + (i + 1) * 125 - 30, 1220, 60, 22, label, 15, 'muted', { align: 'center', fontFamily: GROTESK })),
        ...[
            ['公众号', 92], ['短视频', 86], ['图文笔记', 78], ['社群', 68],
            ['直播', 58], ['搜索', 49], ['邮件', 41], ['线下活动', 33]
        ].flatMap(([label, score], i): El[] => {
            const y = 672 + i * 68;
            const color = i % 2 === 0 ? 'accent' : 'accent2';
            const w = Math.max(26, 500 * Number(score) / 100);
            return [
                text(92, y + 1, 230, 34, String(label), 23, 'ink', { fontWeight: 600 }),
                rect(340, y, 500, 26, 'line', { radius: 13, opacity: 0.88 }),
                rect(340, y, w, 26, color, { radius: 13 }),
                text(860, y - 1, 120, 32, String(score), 22, 'ink', { fontFamily: GROTESK, fontWeight: 700 })
            ];
        }),

        // 底部环形构成
        rect(60, 1304, 468, 424, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        text(92, 1330, 360, 38, '互动构成', 26, 'ink', { fontWeight: 700, letterSpacing: 1 }),
        ring(294, 1550, 110, 'line', 26),
        ...arc(294, 1550, 110, 0, 162, 'accent', 26),
        ...arc(294, 1550, 110, 162, 270, 'accent2', 26),
        ...arc(294, 1550, 110, 270, 360, 'ink', 26, { opacity: 0.35 }),
        text(224, 1518, 140, 56, '68%', 42, 'ink', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        text(214, 1574, 160, 26, '内容互动率', 17, 'muted', { align: 'center', letterSpacing: 1 }),
        ...[
            ['内容推荐 45%', 'accent', 84],
            ['社群传播 30%', 'accent2', 234],
            ['搜索长尾 25%', 'muted', 386]
        ].flatMap(([label, color, x]): El[] => [
            circle(Number(x) + 5, 1700, 10, String(color)),
            text(Number(x) + 20, 1689, 130, 24, String(label), 14, 'ink')
        ]),

        // 底部三条洞察
        rect(552, 1304, 468, 424, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        text(580, 1330, 380, 38, '三条关键洞察', 26, 'ink', { fontWeight: 700, letterSpacing: 1 }),
        ...[
            ['01', '短视频互动领先', '节奏快、信息密度高，\n适合做观点输出与测评。'],
            ['02', '图文笔记更稳', '收藏率高于均值 18%，\n适合清单与教程内容。'],
            ['03', '社群值得加码', '转化率最高，\n建议每周固定两场互动。']
        ].flatMap(([no, title, desc], i): El[] => {
            const y = 1386 + i * 106;
            return [
                circle(594, y + 4, 30, i % 2 === 0 ? 'accent' : 'accent2', { opacity: 0.16 }),
                text(594, y + 11, 30, 22, String(no), 15, i % 2 === 0 ? 'accent' : 'accent2', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
                text(636, y, 340, 32, String(title), 21, 'ink', { fontWeight: 700 }),
                text(636, y + 34, 350, 60, String(desc), 17, 'muted', { lineHeight: 1.5 }),
                ...(i < 2 ? [line(580, y + 92, 412, 'line', 1, { opacity: 0.85 })] : [])
            ];
        }),

        // 页脚
        line(60, 1756, 1020, 'line', 1.5),
        text(60, 1774, 700, 28, '年度内容复盘 · 所有数据为演示占位', 18, 'muted', { letterSpacing: 1 }),
        text(820, 1774, 200, 26, '03 / 04', 17, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),
        ...barcode(60, 1810, 200, 48, 'ink', 4),
        text(290, 1812, 420, 26, 'CONTENT REPORT · 2026', 17, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        text(290, 1842, 420, 24, '1080 × 1920 · 全部文字可编辑', 15, 'muted'),
        text(820, 1824, 200, 26, 'PAGE 04', 16, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V32 荣誉证书 · 经典奖状（A4 · 1240×1754）
 * ===================================================================== */
const certificate: VectorTemplate = {
    id: 'v-print-certificate', no: 'V32', name: '荣誉证书 · 经典奖状', en: 'Certificate of Honor',
    desc: '古典双层边框、角花装饰、星形徽章与印章式认证，烫金质感的正式证书版式，打印即用。',
    tags: ['证书', '奖状', 'A4', '印刷'],
    group: 'print', w: 1240, h: 1754,
    palettes: [
        pal('ivory', '象牙金', '#f8f3e8', '#fffdf7', '#b08d4f', '#7a2e2e', '#221d17', '#857b6c', '#ddd1ba'),
        pal('navy', '藏蓝金', '#f3f1eb', '#ffffff', '#223a5e', '#b08d4f', '#182233', '#737b8a', '#d5d8de'),
        pal('pine', '墨绿金', '#f1f4ee', '#fbfdf9', '#2f5d4a', '#b08d4f', '#18251f', '#6f7f75', '#d5e0d6')
    ],
    elements: [
        rect(0, 0, 1240, 1754, 'bg'),
        ...dotMatrix(110, 108, 20, 1, 52, 0, 'line', 2.5, { opacity: 0.7 }),
        rect(48, 48, 1144, 1658, 'none', { stroke: 'accent', strokeWidth: 6 }),
        rect(76, 76, 1088, 1602, 'none', { stroke: 'accent', strokeWidth: 1.5 }),
        rect(92, 92, 1056, 1570, 'none', { stroke: 'line', strokeWidth: 1.5 }),

        // 四角装饰
        ...([
            [48, 48, 1, 1], [1192, 48, -1, 1], [48, 1706, 1, -1], [1192, 1706, -1, -1]
        ] as [number, number, number, number][]).flatMap(([x, y, sx, sy]): El[] => {
            const px = (v: number): number => (sx > 0 ? x : x - v);
            const py = (v: number): number => (sy > 0 ? y : y - v);
            return [
                rect(Math.min(px(0), px(104)), Math.min(py(0), py(9)), 104, 9, 'accent'),
                rect(Math.min(px(0), px(9)), Math.min(py(0), py(104)), 9, 104, 'accent'),
                rect(Math.min(px(22), px(76)), Math.min(py(22), py(26)), 54, 4, 'accent'),
                rect(Math.min(px(22), px(26)), Math.min(py(22), py(76)), 4, 54, 'accent'),
                diamond(x + sx * 64, y + sy * 64, 16, 'accent2'),
                ring(x + sx * 122, y + sy * 122, 17, 'accent2', 1.5, { opacity: 0.85 }),
                circle(x + sx * 122 - 3, y + sy * 122 - 3, 6, 'accent2')
            ];
        }),
        // 顶部徽记
        line(250, 154, 250, 'accent', 1.5, { opacity: 0.7 }),
        line(740, 154, 250, 'accent', 1.5, { opacity: 0.7 }),
        diamond(620, 154, 14, 'accent2'),
        star(620 - 38, 116, 76, 'accent2', 8, 54),
        text(120, 218, 1000, 140, '荣 誉 证 书', 108, 'ink', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 16, lineHeight: 1.2 }),
        text(120, 372, 1000, 42, 'CERTIFICATE OF HONOR', 28, 'accent', { align: 'center', letterSpacing: 12, fontFamily: GROTESK, fontWeight: 700 }),
        line(420, 432, 400, 'line', 1.5),
        diamond(620, 432, 12, 'accent2'),

        // 正文
        text(120, 484, 1000, 42, '兹 授 予', 30, 'muted', { align: 'center', letterSpacing: 8 }),
        text(120, 544, 1000, 120, '林 知 远', 90, 'ink', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 12, lineHeight: 1.25 }),
        line(380, 680, 480, 'accent', 2.5),
        diamond(620, 680, 14, 'accent2'),
        text(160, 714, 920, 100, '在 2026 年度设计实践中表现卓越，\n以严谨的专业态度与出众的创造力赢得一致认可。', 29, 'ink', { align: 'center', lineHeight: 1.65 }),
        text(120, 832, 1000, 36, '特 颁 此 证，以 资 鼓 励', 27, 'muted', { align: 'center', letterSpacing: 6 }),
        text(120, 910, 1000, 86, '年度杰出设计奖', 62, 'accent', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 6 }),
        line(300, 1034, 250, 'accent2', 1.5, { opacity: 0.8 }),
        line(690, 1034, 250, 'accent2', 1.5, { opacity: 0.8 }),
        star(620 - 20, 1014, 40, 'accent2', 8, 48),

        // 印章
        ring(620, 1250, 100, 'accent', 5),
        ring(620, 1250, 85, 'accent2', 1.5, { dash: 'dashed' }),
        ...orbit(620, 1250, 94, 24, 5, 5, 'accent2', { opacity: 0.8 }, 0, 0),
        circle(540, 1170, 160, 'accent', { opacity: 0.06 }),
        text(540, 1210, 160, 84, '荣誉\n认证', 30, 'accent', { align: 'center', fontWeight: 700, lineHeight: 1.35 }),

        // 签名区
        ...[
            ['周明远', '评审委员会主席', 180],
            ['顾清和', '年度评审团', 770]
        ].flatMap(([name, role, x]): El[] => [
            text(Number(x), 1416, 290, 52, String(name), 40, 'ink', { align: 'center', fontFamily: KAI, letterSpacing: 6 }),
            line(Number(x), 1478, 290, 'ink', 2),
            text(Number(x), 1492, 290, 32, String(role), 23, 'ink', { align: 'center', letterSpacing: 2 }),
            text(Number(x), 1532, 290, 26, '2026 年 12 月', 19, 'muted', { align: 'center', letterSpacing: 2 })
        ]),

        // 页脚
        text(120, 1590, 1000, 26, '证书编号：NO. 2026-0891', 19, 'muted', { align: 'center', letterSpacing: 4, fontFamily: GROTESK }),
        text(120, 1630, 1000, 24, '本证书为虚构示例 · 可自由替换文字与姓名', 17, 'muted', { align: 'center', letterSpacing: 1 })
    ]
};

/* ========================================================================
 * V33 艺术展海报 · A3（A3 · 1240×1754）
 * ===================================================================== */
const artPoster: VectorTemplate = {
    id: 'v-print-artposter', no: 'V33', name: '艺术展海报 · A3', en: 'Art Poster A3',
    desc: '超大字标题、圆形与方形构成的几何主视觉，撞色与留白并置，适合艺术展与创意活动印刷。',
    tags: ['艺术展', '海报', 'A3', '几何'],
    group: 'print', w: 1240, h: 1754,
    palettes: [
        pal('manifesto', '宣言红黑', '#efe9dc', '#f8f4eb', '#e03c31', '#171717', '#151515', '#777168', '#d4cbbb'),
        pal('electric', '电光蓝', '#0d1230', '#161d45', '#5b8cff', '#ffd166', '#f2f5ff', '#8f9ac8', '#2a3466'),
        pal('lime', '酸橙', '#0e0e0e', '#171717', '#ccff00', '#f2f2f2', '#f5f5f0', '#908f88', '#2a2a2a')
    ],
    elements: [
        rect(0, 0, 1240, 1754, 'bg'),
        ...dotMatrix(70, 50, 21, 1, 55, 0, 'line', 2.5, { opacity: 0.7 }),
        text(70, 50, 800, 30, '当代艺术展 / CONTEMPORARY ART EXHIBITION', 20, 'ink', { letterSpacing: 3 }),
        text(900, 52, 270, 28, 'NO. 04 / 2026', 18, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(70, 94, 1100, 'ink', 2),

        // 巨型标题
        text(66, 118, 1100, 230, '形态之外', 210, 'ink', { fontWeight: 900, letterSpacing: 8, lineHeight: 1.05 }),
        text(70, 352, 1100, 104, 'BEYOND FORM', 96, 'accent', { fontFamily: DISPLAY, fontWeight: 700, letterSpacing: 4, lineHeight: 1.05 }),
        text(70, 486, 720, 32, '一场关于边界、留白与感知的展览', 25, 'muted', { letterSpacing: 2 }),
        text(820, 486, 350, 96, '2026.03.08\n— 06.20', 38, 'ink', { align: 'right', fontWeight: 700, lineHeight: 1.25, fontFamily: GROTESK }),

        // 几何主视觉
        rect(170, 720, 290, 290, 'accent2', { opacity: 0.92, rotation: 12 }),
        rect(198, 748, 234, 234, 'none', { stroke: 'bg', strokeWidth: 2, rotation: 12, opacity: 0.55 }),
        ring(840, 930, 280, 'accent2', 2, { opacity: 0.65 }),
        circle(560, 650, 560, 'accent'),
        rect(560, 930, 560, 300, 'bg'),
        line(70, 930, 480, 'ink', 2, { opacity: 0.35 }),
        circle(760, 790, 110, 'surface'),
        ring(815, 845, 55, 'accent2', 2),
        vline(888, 620, 600, 'ink', 24),
        triangle(960, 1040, 240, 250, 'accent2', 40),
        star(320, 1080, 200, 'accent', 16, 50),
        ...dotMatrix(990, 640, 4, 8, 24, 24, 'accent2', (c, r) => 6 + ((c + r) % 4) * 2, { opacity: 0.85 }),
        ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((i): El[] => [
            rect(70 + i * 36, 1170, 36, 36, i % 2 === 0 ? 'accent2' : 'accent'),
            rect(70 + i * 36, 1206, 36, 36, i % 2 === 0 ? 'accent' : 'bg')
        ]),
        line(70, 1350, 1100, 'ink', 4),
        text(70, 1292, 600, 28, 'FORM / VOID / LIGHT', 19, 'muted', { letterSpacing: 6, fontFamily: GROTESK }),
        text(820, 1292, 350, 28, '01 — 03 · 装置与图像', 18, 'muted', { align: 'right', letterSpacing: 2 }),

        // 展讯
        line(70, 1378, 1100, 'line', 1.5),
        ...[
            ['展期 / DATE', '2026.03.08 — 06.20', '10:00 — 18:00 · 周一闭馆', 70, 250],
            ['地点 / VENUE', '城市美术馆 1 号厅', '城市文化广场东侧', 350, 270],
            ['票务 / TICKET', '早鸟 ¥ 45 / 全价 ¥ 68', '学生与长者半价', 660, 270]
        ].flatMap(([label, main, sub, x, w]): El[] => [
            text(Number(x), 1402, Number(w), 24, String(label), 16, 'accent', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
            text(Number(x), 1434, Number(w), 34, String(main), 23, 'ink', { fontWeight: 700 }),
            text(Number(x), 1476, Number(w), 24, String(sub), 17, 'muted')
        ]),
        rect(950, 1400, 220, 172, 'surface', { radius: 12, stroke: 'line', strokeWidth: 1.5 }),
        { type: 'qr', x: 972, y: 1420, w: 132, h: 132, qrText: QR_DEMO_URL, qrDark: 'ink' },
        text(950, 1576, 220, 26, '扫码购票', 18, 'muted', { align: 'center', letterSpacing: 2 }),
        line(70, 1630, 1100, 'ink', 2),
        text(70, 1646, 820, 26, '所有作品与信息均为虚构示例 · 原生矢量模板', 17, 'muted', { letterSpacing: 1 }),
        text(940, 1646, 230, 26, 'A3 / 04', 17, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        ...cornerMarks(34, 34, 1172, 1686, 24, 'ink', 2)
    ]
};

/* ========================================================================
 * V34 婚礼请柬 · 植物花环（A4 · 1240×1754）
 * ===================================================================== */
const wedding: VectorTemplate = {
    id: 'v-print-wedding', no: 'V34', name: '婚礼请柬 · 植物花环', en: 'Botanical Wedding',
    desc: '枝叶与浆果围合成圆形花环，衬线 Romano 字体居中排版，还可自由改色适配不同婚礼主题。',
    tags: ['婚礼', '请柬', '花环', 'A4'],
    group: 'print', w: 1240, h: 1754,
    palettes: [
        pal('cream', '奶油花园', '#f6efe4', '#fffaf1', '#8a9a5b', '#c98a7a', '#2b261f', '#8a8174', '#e2d8c8'),
        pal('mist', '雾蓝花园', '#edf1f4', '#fbfdfe', '#5f7d8a', '#c98a7a', '#1c2a30', '#7a878e', '#d8e0e5'),
        pal('night', '暗夜花园', '#16201b', '#1f2c26', '#c9a45c', '#b98a7a', '#f1ece0', '#99a79f', '#2e3d35')
    ],
    elements: [
        rect(0, 0, 1240, 1754, 'bg'),
        ...dotMatrix(120, 108, 20, 1, 52, 0, 'line', 2.5, { opacity: 0.65 }),
        rect(54, 54, 1132, 1646, 'none', { stroke: 'accent', strokeWidth: 2 }),
        rect(74, 74, 1092, 1606, 'none', { stroke: 'line', strokeWidth: 1.2 }),
        ...cornerMarks(92, 92, 1056, 1570, 30, 'accent', 1.5),
        text(120, 112, 1000, 32, 'WEDDING INVITATION', 20, 'accent', { align: 'center', letterSpacing: 12, fontFamily: GROTESK, fontWeight: 700 }),
        text(120, 150, 1000, 30, '婚 礼 邀 请 函', 23, 'muted', { align: 'center', letterSpacing: 10 }),
        star(620 - 16, 186, 32, 'accent2', 6, 45),

        // 植物花环
        ring(620, 840, 380, 'accent', 2, { opacity: 0.45 }),
        ring(620, 840, 356, 'accent', 1, { opacity: 0.32, dash: 'dotted' }),
        ...orbit(620, 840, 384, 28, 34, 86, 'accent', { opacity: 0.85 }, 0, 90),
        ...orbit(620, 840, 350, 24, 26, 66, 'accent2', { opacity: 0.75 }, 15, 90),
        ...orbit(620, 840, 404, 20, 12, 12, 'accent2', { opacity: 0.9 }, 10, 0),
        ...orbit(620, 840, 368, 16, 8, 8, 'accent', { opacity: 0.8 }, 22.5, 0),
        star(598, 418, 44, 'accent2', 6, 45),

        // 花环内文案
        text(220, 610, 800, 30, 'TOGETHER WITH OUR FAMILIES', 20, 'accent', { align: 'center', letterSpacing: 8, fontFamily: GROTESK, fontWeight: 700 }),
        text(170, 660, 900, 106, '我们结婚啦', 86, 'ink', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 10, lineHeight: 1.22 }),
        line(520, 792, 200, 'accent', 1.5),
        diamond(620, 792, 12, 'accent2'),
        text(200, 818, 840, 34, '诚 邀 您 见 证 我 们 的 幸 福 时 刻', 25, 'muted', { align: 'center', letterSpacing: 4 }),
        text(150, 882, 940, 72, '林知远  &  苏晚晴', 56, 'ink', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 2, lineHeight: 1.25 }),
        text(200, 996, 840, 48, '2026 年 10 月 1 日 · 星期四', 36, 'accent', { align: 'center', fontWeight: 700, letterSpacing: 2 }),
        text(200, 1060, 840, 32, '农历八月廿一 · 上午 11:18', 23, 'muted', { align: 'center', letterSpacing: 2 }),

        // 下部信息
        line(280, 1322, 190, 'accent', 1.5),
        line(770, 1322, 190, 'accent', 1.5),
        diamond(620, 1322, 12, 'accent2'),
        text(200, 1352, 840, 32, '仪 式 地 点', 21, 'muted', { align: 'center', letterSpacing: 8 }),
        text(170, 1398, 900, 44, '城市花园酒店 · 三层宴会厅', 31, 'ink', { align: 'center', letterSpacing: 2 }),
        text(200, 1450, 840, 30, '城市滨江大道 88 号 · 免费停车', 21, 'muted', { align: 'center', letterSpacing: 1 }),
        rect(420, 1502, 400, 54, 'accent', { radius: 27 }),
        text(420, 1516, 400, 30, '确认出席 · HAVE A SEAT', 21, '#ffffff', { align: 'center', fontWeight: 700, letterSpacing: 2 }),
        text(200, 1592, 840, 30, '期待与您分享这一刻的喜悦', 21, 'muted', { align: 'center', letterSpacing: 4, fontFamily: SERIF })
    ]
};

/* ========================================================================
 * V35 复古车票 · 入场券（1200×600）
 * ===================================================================== */
const ticket: VectorTemplate = {
    id: 'v-print-ticket', no: 'V35', name: '复古车票 · 入场券', en: 'Retro Ticket',
    desc: '带撕线齿孔、副券、条形码与纪念章的复古票根，活动入场券、展览门票与代金券都能直接套用。',
    tags: ['票根', '入场券', '复古', '横版'],
    group: 'print', w: 1200, h: 600,
    palettes: [
        pal('kraft', '复古牛皮', '#efe1c8', '#f7edd8', '#8c3b2a', '#2d5a4d', '#2a2118', '#7c6c58', '#d9c7a8'),
        pal('night', '午夜车票', '#121a24', '#1a2634', '#e8b45a', '#e36a4a', '#f3e9da', '#92a0ae', '#2a3a4c'),
        pal('mint', '薄荷旧票', '#e5efe6', '#f2f8f2', '#2f6b58', '#c05a3a', '#1a2a23', '#6f8177', '#cadcd0')
    ],
    elements: [
        rect(0, 0, 1200, 600, 'bg'),
        ...dotMatrix(60, 44, 18, 1, 60, 0, 'line', 2.5, { opacity: 0.65 }),
        rect(50, 66, 1100, 468, 'surface', { radius: 22, shadow: { x: 0, y: 14, blur: 34, color: '#000000', opacity: 0.16 } }),
        rect(66, 82, 1068, 436, 'none', { stroke: 'accent', strokeWidth: 1.2, radius: 16, opacity: 0.55 }),
        // 撕线齿孔与缺口
        ...perforation(886, 88, 424, 18, 5, 'accent', true, { opacity: 0.55 }),
        circle(864, 44, 44, 'bg'),
        circle(864, 512, 44, 'bg'),

        // 主券
        text(84, 88, 500, 30, 'ADMIT ONE · 入场券', 20, 'accent', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(630, 90, 240, 26, 'NO. 002618', 19, 'muted', { align: 'right', fontFamily: GROTESK, letterSpacing: 2 }),
        line(84, 126, 776, 'accent', 2),
        text(84, 140, 760, 106, '时光列车', 92, 'ink', { fontFamily: SERIF, fontWeight: 700, letterSpacing: 8, lineHeight: 1.15 }),
        text(88, 252, 700, 42, 'THE TIME EXPRESS', 32, 'accent', { fontFamily: GROTESK, fontWeight: 700, letterSpacing: 8 }),

        // 纪念章
        ring(790, 230, 56, 'accent', 2.5, { opacity: 0.85 }),
        ring(790, 230, 45, 'accent', 1.5, { dash: 'dashed', opacity: 0.75 }),
        star(770, 188, 40, 'accent', 8, 45),
        text(740, 238, 100, 24, '2026', 18, 'accent', { align: 'center', fontFamily: GROTESK, fontWeight: 700, letterSpacing: 2 }),

        // 路线
        text(84, 322, 170, 24, '起点 / FROM', 15, 'muted', { letterSpacing: 3, fontFamily: GROTESK }),
        text(84, 346, 170, 44, '日常', 32, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(650, 322, 210, 24, '终点 / TO', 15, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),
        text(650, 346, 210, 44, '远方', 32, 'ink', { align: 'right', fontWeight: 700, letterSpacing: 2 }),
        circle(272, 358, 16, 'accent'),
        line(296, 363, 136, 'accent', 3, { dash: 'dashed' }),
        circle(440, 355, 16, 'accent2'),
        line(456, 363, 136, 'accent', 3, { dash: 'dashed' }),
        circle(592, 358, 16, 'accent'),
        text(400, 326, 120, 24, '途经 12 站', 15, 'muted', { align: 'center', letterSpacing: 1 }),

        // 票面信息
        ...[
            ['日期 / DATE', '2026.12.31', 84],
            ['时间 / TIME', '20:00', 250],
            ['检票 / GATE', 'A-07', 420],
            ['座位 / SEAT', '自由席', 596]
        ].flatMap(([label, value, x]): El[] => [
            text(Number(x), 420, 160, 22, String(label), 14, 'muted', { letterSpacing: 2 }),
            text(Number(x), 442, 160, 32, String(value), 23, 'ink', { fontWeight: 700 })
        ]),
        ...barcode(84, 486, 160, 28, 'ink', 2),
        text(262, 490, 420, 24, 'RETRO TICKET · SERIES 05 / 2026', 15, 'muted', { letterSpacing: 3, fontFamily: GROTESK }),

        // 副券
        text(900, 96, 236, 28, 'ADMIT ONE', 17, 'accent', { align: 'center', letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(900, 136, 236, 44, '入 场 券', 34, 'ink', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 4 }),
        { type: 'qr', x: 954, y: 196, w: 136, h: 136, qrText: QR_DEMO_URL, qrDark: 'ink' },
        text(900, 344, 236, 24, '扫码验票入场', 17, 'muted', { align: 'center', letterSpacing: 2 }),
        line(916, 384, 204, 'accent', 1.5, { opacity: 0.7 }),
        text(900, 398, 236, 48, '¥ 128', 38, 'accent', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        text(900, 454, 236, 24, '对号入座 · 过期作废', 15, 'muted', { align: 'center', letterSpacing: 1 }),

        // 外部微文案
        text(60, 556, 600, 24, 'RETRO TICKET SERIES · NO. 05', 15, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        text(820, 556, 320, 24, '1200 × 600 · 可编辑', 15, 'muted', { align: 'right', letterSpacing: 2 })
    ]
};

/* ========================================================================
 * V36 极简作品集封面 · A4（A4 · 1240×1754）
 * ===================================================================== */
function artTile(x: number, y: number, idx: number): El[] {
    const ax = x + 12;
    const ay = y + 12;
    const base: El[] = [rect(ax, ay, 316, 194, 'bg')];
    if (idx === 0) {
        return [
            ...base,
            circle(ax + 72, ay + 18, 158, 'accent'),
            ring(ax + 151, ay + 97, 52, 'surface', 3),
            vline(ax + 250, ay + 20, 154, 'accent2', 18),
            ...dotMatrix(ax + 20, ay + 150, 5, 2, 18, 18, 'ink', 4, { opacity: 0.5 })
        ];
    }
    if (idx === 1) {
        return [
            ...base,
            triangle(ax + 70, ay + 18, 170, 158, 'accent2', 50),
            circle(ax + 168, ay + 86, 108, 'accent'),
            line(ax + 20, ay + 176, 276, 'ink', 2),
            ...dotMatrix(ax + 38, ay + 32, 3, 3, 18, 18, 'ink', 4, { opacity: 0.55 })
        ];
    }
    if (idx === 2) {
        return [
            ...base,
            ...[0, 1, 2, 3, 4, 5, 6].map((i): El => rect(ax + 20, ay + 24 + i * 22, [150, 110, 180, 90, 170, 130, 200][i], 12, i % 3 === 0 ? 'accent' : i % 3 === 1 ? 'accent2' : 'ink', { radius: 6 })),
            ring(ax + 248, ay + 74, 40, 'ink', 2),
            circle(ax + 248, ay + 74, 18, 'accent')
        ];
    }
    if (idx === 3) {
        return [
            ...base,
            ...[0, 1, 2, 3].flatMap((c): El[] => [0, 1, 2].map((r): El => rect(ax + 28 + c * 42, ay + 28 + r * 42, 42, 42, (c + r) % 2 === 0 ? 'accent' : 'accent2'))),
            circle(ax + 250, ay + 140, 48, 'ink'),
            line(ax + 20, ay + 162, 220, 'ink', 2)
        ];
    }
    if (idx === 4) {
        return [
            ...base,
            ring(ax + 158, ay + 97, 70, 'accent', 22),
            star(ax + 116, ay + 55, 84, 'accent2', 8, 45),
            ...dotMatrix(ax + 262, ay + 26, 2, 4, 18, 24, 'ink', 5, { opacity: 0.6 })
        ];
    }
    return [
        ...base,
        circle(ax + 72, ay + 20, 150, 'accent2'),
        rect(ax + 72, ay + 95, 150, 99, 'bg'),
        vline(ax + 140, ay + 18, 150, 'ink', 14),
        triangle(ax + 210, ay + 110, 90, 72, 'accent', 50),
        line(ax + 20, ay + 176, 276, 'ink', 2)
    ];
}

const portfolio: VectorTemplate = {
    id: 'v-print-portfolio', no: 'V36', name: '极简作品集封面', en: 'Portfolio Cover',
    desc: '宋体大标题、巨幅年份数字与六格作品缩略图，杂志感网格排版，适合设计师个人作品集与提案封面。',
    tags: ['作品集', '封面', '极简', 'A4'],
    group: 'print', w: 1240, h: 1754,
    palettes: [
        pal('paper', '纸白墨黑', '#f2f0eb', '#faf8f3', '#e2542e', '#1b1b1b', '#151515', '#77746e', '#d8d5cd'),
        pal('midnight', '午夜银', '#121316', '#1b1d22', '#d7ff3f', '#e9e7e0', '#f0eee8', '#8e8f94', '#2b2e35'),
        pal('sand', '沙色极简', '#e8e1d5', '#f5f0e6', '#7a4a2c', '#2f4438', '#241d16', '#7b7163', '#d3c8b8')
    ],
    elements: [
        rect(0, 0, 1240, 1754, 'bg'),
        ...[90, 180, 270, 360, 450, 540, 630, 720, 810, 900, 990, 1080, 1170].map((x): El => vline(x, 0, 1754, 'line', 1, { opacity: 0.4 })),
        rect(44, 44, 1152, 1666, 'none', { stroke: 'line', strokeWidth: 1.5 }),
        ...cornerMarks(64, 64, 1112, 1626, 28, 'ink', 2),
        text(80, 64, 500, 30, 'PORTFOLIO / 2026', 21, 'ink', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(640, 64, 480, 30, 'SELECTED WORKS 2024—2026', 19, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),
        line(80, 112, 1080, 'ink', 2),

        // 超大年份与标题
        text(600, 132, 560, 420, '26', 400, 'accent', { fontFamily: FRAUNCES, fontWeight: 700, lineHeight: 1.05 }),
        text(80, 152, 540, 340, '作品\n选集', 150, 'ink', { fontFamily: SERIF, fontWeight: 700, lineHeight: 1.12, letterSpacing: 4 }),
        text(84, 522, 440, 76, '设计与视觉实践\n品牌 / 编辑 / 数字体验', 24, 'muted', { lineHeight: 1.55 }),
        ...[0, 1, 2, 3].map((i): El => circle(960 + i * 30, 560, 14, i % 2 === 0 ? 'accent' : 'accent2', { opacity: 0.8 })),
        line(80, 628, 1080, 'line', 1.5),

        // 六格作品缩略图
        ...[0, 1, 2, 3, 4, 5].flatMap((i): El[] => {
            const x = 80 + (i % 3) * 370;
            const y = 660 + Math.floor(i / 3) * 298;
            const titles = ['品牌视觉系统', '海报与活动主视觉', '编辑与画册设计', '包装与图形实验', '数字体验界面', '空间导视系统'];
            const cats = ['品牌', '海报', '编辑', '包装', '数字', '空间'];
            return [
                rect(x, y, 340, 270, 'surface', { radius: 14, stroke: 'line', strokeWidth: 1.5, shadow: { x: 0, y: 10, blur: 22, color: '#000000', opacity: 0.07 } }),
                ...artTile(x, y, i),
                text(x + 16, y + 220, 220, 28, '0' + (i + 1) + ' / ' + titles[i], 17, 'ink', { fontWeight: 600, letterSpacing: 1 }),
                text(x + 220, y + 222, 104, 24, cats[i], 14, 'muted', { align: 'right', letterSpacing: 2 })
            ];
        }),
        line(80, 1278, 1080, 'ink', 2),

        // 底部个人信息
        text(80, 1300, 500, 26, 'DESIGNER / 设计者', 16, 'accent', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        text(80, 1338, 600, 62, '你的名字', 46, 'ink', { fontFamily: SERIF, fontWeight: 700, letterSpacing: 2 }),
        text(80, 1412, 600, 74, '专注品牌视觉、编辑设计与数字体验，\n用克制的表达，做有温度的设计。', 22, 'muted', { lineHeight: 1.55 }),
        text(760, 1300, 400, 26, 'CONTACT / 联系', 16, 'accent', { align: 'right', letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        text(760, 1338, 400, 34, 'hello@example.com', 25, 'ink', { align: 'right', fontFamily: GROTESK }),
        text(760, 1384, 400, 34, '+86 138 0000 0000', 25, 'ink', { align: 'right', fontFamily: GROTESK }),
        text(760, 1432, 400, 28, '城市 · 创意园区 A 座', 21, 'muted', { align: 'right' }),

        // 底部条形码
        ...barcode(80, 1530, 200, 54, 'ink', 6),
        text(300, 1536, 360, 24, 'PORTFOLIO 2026', 17, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        text(300, 1568, 360, 24, '01 — 06 / EDITION 01', 15, 'muted', { letterSpacing: 2, fontFamily: GROTESK }),
        text(900, 1560, 260, 24, 'PAGE 01', 17, 'ink', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(80, 1620, 1080, 'line', 1.5),
        text(80, 1634, 800, 24, '© 2026 PORTFOLIO · ALL WORKS ARE FICTIONAL', 14, 'muted', { letterSpacing: 3, fontFamily: GROTESK }),
        text(900, 1634, 260, 24, 'A4 / 01', 14, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

export const INFO_PRINT_TEMPLATES: VectorTemplate[] = [
    ringsReport, timeline, funnel, pyramid, mindmap, barReport,
    certificate, artPoster, wedding, ticket, portfolio
];
