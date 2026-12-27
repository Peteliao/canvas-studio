/* 高设计感原生矢量模板 · 横版封面 / 展板（16:9 与宽幅） */
import type { VectorTemplate } from './template-core';
import type { El } from './template-vector-kit';
import {
    DISPLAY, GROTESK, KAI, PLAYFAIR, SERIF,
    arc, circle, cornerMarks, diamond, dotMatrix, hatch, line,
    orbit, pal, perforation, polyline, progressBar, rays, rect,
    ring, segment, sprockets, star, text, triangle, vline
} from './template-vector-kit';

/* ========================================================================
 * V20 建筑蓝图 · 规划展板（16:9 · 1920×1080）
 * 精密制图规范：主次网格 + 轴网编号 + 尺寸链 + 剖切与标高 + 原生指标表 + 工程图签
 * ===================================================================== */
const blueprint: VectorTemplate = {
    id: 'v-landscape-blueprint', no: 'V20', name: '建筑蓝图 · 规划展板', en: 'Blueprint Plan',
    desc: '轴网编号、总平面线稿、连续尺寸链、标高与剖切符号、原生可编辑技术经济指标表及标准工程图签，精密如真实设计展板。',
    tags: ['建筑', '蓝图', '规划', '16:9'],
    group: 'landscape', w: 1920, h: 1080,
    palettes: [
        pal('bluenight', '蓝图白线', '#0d2b52', '#123768', '#e8f0ff', '#6fb3ff', '#eaf2ff', '#8fb2da', '#2a5a94'),
        pal('bluepaper', '蓝图米色', '#e9e4d8', '#f5f1e7', '#1f3b57', '#b4532f', '#1c2a38', '#6f726f', '#cfc7b6'),
        pal('bluegreen', '墨绿图纸', '#0f2724', '#163631', '#d9f0d8', '#e3b55a', '#e9f4e8', '#8fb0a6', '#2c524b')
    ],
    elements: [
        rect(0, 0, 1920, 1080, 'bg'),
        // 主次制图网格与图框分区
        ...Array.from({ length: 32 }, (_, i) => i * 60).map((x): El => vline(x, 0, 1080, 'line', 1, { opacity: 0.28 })),
        ...Array.from({ length: 18 }, (_, i) => i * 60).map((y): El => line(0, y, 1920, 'line', 1, { opacity: 0.28 })),
        ...[240, 480, 720, 960, 1200, 1440, 1680].map((x): El => vline(x, 0, 1080, 'line', 1.6, { opacity: 0.55 })),
        ...[240, 480, 720, 960].map((y): El => line(0, y, 1920, 'line', 1.6, { opacity: 0.55 })),
        rect(36, 36, 1848, 1008, 'none', { stroke: 'accent', strokeWidth: 2.5 }),
        rect(50, 50, 1820, 980, 'none', { stroke: 'accent2', strokeWidth: 1, opacity: 0.5 }),
        ...cornerMarks(66, 66, 1788, 948, 28, 'accent2', 2),
        ...Array.from({ length: 8 }, (_, i): El[] => {
            const x = 36 + i * 231;
            return [
                vline(x, 36, 8, 'accent2', 2),
                vline(x, 1036, 8, 'accent2', 2),
                text(x + 10, 40, 28, 20, String.fromCharCode(65 + i), 13, 'accent2', { fontFamily: GROTESK, opacity: 0.8 })
            ];
        }).flat(),
        ...Array.from({ length: 5 }, (_, i) => {
            const y = 36 + i * 202;
            return [
                vline(36, y, 10, 'accent2', 2),
                vline(1874, y, 10, 'accent2', 2),
                text(42, y + 8, 22, 20, String(i + 1), 13, 'accent2', { fontFamily: GROTESK, opacity: 0.8 })
            ];
        }).flat(),

        // 左侧：项目标题 + 核心指标 + 原生表格指标表 + 图例
        text(88, 92, 412, 26, 'URBAN REGENERATION / MASTER PLAN', 17, 'accent2', { letterSpacing: 3, fontFamily: GROTESK }),
        text(88, 130, 412, 172, '城市更新\n概念规划展', 68, 'ink', { fontFamily: SERIF, fontWeight: 700, lineHeight: 1.18 }),
        text(88, 316, 412, 32, '从旧街区到新日常 · 公共空间提案', 21, 'muted'),
        line(88, 366, 92, 'accent2', 3),
        rect(180, 362, 8, 8, 'accent2'),
        ...[
            ['4.2', 'ha', '规划用地面积', 0.72],
            ['38', '%', '公共开放空间占比', 0.38],
            ['12', '处', '保留与更新建筑', 0.6]
        ].flatMap(([v, unit, label, pct], i): El[] => {
            const y = 400 + i * 82;
            return [
                text(88, y, 124, 52, String(v), 46, 'accent2', { fontFamily: GROTESK, fontWeight: 700 }),
                text(206, y + 22, 56, 24, String(unit), 18, 'accent2', { fontFamily: SERIF }),
                text(254, y + 18, 246, 28, String(label), 21, 'muted'),
                ...progressBar(88, y + 62, 412, 3, Number(pct), 'line', 'accent2', 0)
            ];
        }),
        // 技术经济指标表（原生可编辑 table）
        {
            type: 'table', x: 88, y: 658, w: 412, h: 170, name: '技术经济指标表',
            table: {
                rows: [
                    ['技术经济指标 / INDEX', ''],
                    ['规划用地面积', '4.2 ha'],
                    ['总建筑面积', '68,000 ㎡'],
                    ['公共绿地率', '38 %'],
                    ['地下停车位', '320 个']
                ],
                colWidths: [0.6, 0.4],
                presetStyle: 'minimal',
                headerRows: 1,
                borderColor: 'line',
                borderWidth: 1.2,
                headerBg: 'transparent',
                headerTextColor: 'accent2',
                evenBg: 'transparent',
                oddBg: 'transparent',
                cellPadding: 10,
                lineHeight: 1.2,
                fontSize: 17,
                fontFamily: GROTESK,
                textColor: 'ink',
                colStyles: {
                    0: { align: 'left', vAlign: 'middle' },
                    1: { align: 'right', vAlign: 'middle', fontWeight: 600, color: 'ink' }
                },
                merge: [{ r1: 0, c1: 0, r2: 0, c2: 1 }]
            }
        },
        // 图例
        text(88, 858, 300, 26, '图例 / LEGEND', 16, 'accent2', { letterSpacing: 3, fontFamily: GROTESK }),
        line(88, 890, 412, 'line', 1, { opacity: 0.8 }),
        rect(88, 908, 26, 16, 'surface', { opacity: 0.55, stroke: 'accent', strokeWidth: 2 }),
        text(124, 904, 120, 26, '更新建筑', 16, 'muted'),
        rect(278, 908, 26, 16, 'accent2', { opacity: 0.28, stroke: 'accent2', strokeWidth: 1.4 }),
        text(314, 904, 120, 26, '保留改造', 16, 'muted'),
        ring(101, 956, 9, 'accent2', 1.5, { opacity: 0.85 }),
        circle(98, 953, 5, 'accent2', { opacity: 0.7 }),
        text(124, 946, 120, 26, '景观乔木', 16, 'muted'),
        line(278, 956, 26, 'accent2', 2, { dash: 'dashed' }),
        text(314, 946, 120, 26, '步行流线', 16, 'muted'),

        // 中央总平面：场地边界与轴网
        rect(560, 158, 840, 692, 'none', { stroke: 'accent2', strokeWidth: 1.5, dash: 'dashed', radius: 12, opacity: 0.85 }),
        text(568, 168, 200, 22, 'SITE BOUNDARY / 用地红线', 14, 'accent2', { letterSpacing: 2, fontFamily: GROTESK, opacity: 0.85 }),
        ...[660, 860, 1060, 1260].map((x, i): El[] => [
            vline(x, 170, 660, 'accent2', 1, { dash: 'dashed', opacity: 0.32 }),
            circle(x - 13, 132, 26, 'none', { stroke: 'accent2', strokeWidth: 1.2, opacity: 0.85 }),
            text(x - 13, 137, 26, 20, String.fromCharCode(65 + i), 13, 'accent2', { align: 'center', fontFamily: GROTESK, fontWeight: 700 })
        ]).flat(),
        ...[280, 480, 680].map((y, i): El[] => [
            line(560, y, 840, 'accent2', 1, { dash: 'dashed', opacity: 0.32 }),
            circle(534, y - 13, 26, 'none', { stroke: 'accent2', strokeWidth: 1.2, opacity: 0.85 }),
            text(534, y - 8, 26, 20, String(i + 1), 13, 'accent2', { align: 'center', fontFamily: GROTESK, fontWeight: 700 })
        ]).flat(),

        // A 区：主楼 + 内院天井 + 柱网 + 入口台阶
        rect(640, 250, 340, 210, 'surface', { opacity: 0.45, stroke: 'accent', strokeWidth: 2.5 }),
        ...dotMatrix(660, 270, 7, 5, 50, 42, 'accent', (c, r) =>
            c >= 2 && c <= 4 && r >= 1 && r <= 2 ? 0 : 2.6, { opacity: 0.65 }),
        rect(720, 310, 180, 90, 'bg', { stroke: 'accent2', strokeWidth: 1.2, dash: 'dashed' }),
        ...hatch(724, 314, 172, 82, 20, 'accent2', 1, 0.36),
        text(810, 344, 100, 24, '中庭', 16, 'accent2', { align: 'center', letterSpacing: 2 }),
        ...[0, 1, 2].map((i): El => line(760, 468 + i * 7, 100, 'accent', 1.1, { opacity: 0.65 })),
        text(810, 498, 100, 22, '主入口', 14, 'accent2', { align: 'center', fontFamily: GROTESK, opacity: 0.85 }),
        // 北翼与东亭
        rect(1040, 210, 200, 140, 'surface', { opacity: 0.35, stroke: 'accent', strokeWidth: 2.2 }),
        ...hatch(1056, 226, 168, 108, 18, 'accent2', 1, 0.4),
        rect(1110, 430, 180, 140, 'none', { stroke: 'accent', strokeWidth: 2 }),
        ring(1200, 500, 46, 'accent2', 1.5),
        ring(1200, 500, 22, 'accent2', 1, { opacity: 0.55 }),
        line(1154, 500, 92, 'accent2', 1, { opacity: 0.55 }),
        vline(1200, 454, 92, 'accent2', 1, { opacity: 0.55 }),
        // C 区：南侧街区与配套
        rect(640, 560, 280, 170, 'surface', { opacity: 0.36, stroke: 'accent', strokeWidth: 2.2 }),
        ...hatch(656, 576, 248, 138, 20, 'accent2', 1, 0.36),
        rect(730, 610, 100, 70, 'bg', { stroke: 'accent', strokeWidth: 1.5 }),
        rect(960, 570, 130, 160, 'surface', { opacity: 0.3, stroke: 'accent', strokeWidth: 1.8 }),
        ...hatch(974, 584, 102, 132, 18, 'accent2', 1, 0.32),
        // 连廊
        rect(980, 360, 130, 28, 'accent2', { opacity: 0.35, stroke: 'accent2', strokeWidth: 1.2 }),
        line(1110, 374, 90, 'accent', 1.6, { opacity: 0.65 }),

        // 景观乔木与滨水界面
        ...[
            [606, 410, 40], [608, 620, 36], [970, 250, 34], [1320, 330, 46],
            [1270, 650, 48], [980, 770, 38], [1120, 770, 34], [1330, 450, 32]
        ].flatMap(([x, y, d]): El[] => [
            circle(x - d / 2, y - d / 2, d, 'accent2', { opacity: 0.2 }),
            ring(x, y, d / 2, 'accent2', 1.4, { opacity: 0.8 }),
            circle(x - 2.5, y - 2.5, 5, 'accent2', { opacity: 0.85 })
        ]),
        ...polyline([[1180, 800], [1260, 768], [1340, 778], [1400, 738]], 'accent2', 2, { opacity: 0.8 }),
        ...polyline([[1188, 812], [1268, 780], [1348, 790], [1404, 752]], 'accent2', 1, { opacity: 0.45 }),
        text(1276, 796, 120, 22, '滨水界面', 14, 'accent2', { opacity: 0.85 }),
        // 步行流线与箭头
        ...polyline([[592, 520], [700, 520], [860, 522], [1000, 522], [1140, 522], [1300, 560], [1340, 680]], 'accent2', 2.2, { dash: 'dashed', opacity: 0.9 }),
        segment(1320, 648, 1340, 680, 'accent2', 2, { endCap: 'arrowSolid', opacity: 0.9 }),

        // 连续尺寸链与剖切符号
        line(640, 204, 650, 'accent2', 1.1, { opacity: 0.85 }),
        ...[640, 980, 1290].map((x): El => vline(x, 194, 20, 'accent2', 1.1, { opacity: 0.85 })),
        text(748, 182, 130, 22, '32.0 m', 15, 'accent2', { align: 'center', fontFamily: GROTESK }),
        text(1096, 182, 130, 22, '24.0 m', 15, 'accent2', { align: 'center', fontFamily: GROTESK }),
        vline(602, 250, 480, 'accent2', 1.1, { opacity: 0.85 }),
        ...[250, 460, 730].map((y): El => line(592, y, 20, 'accent2', 1.1, { opacity: 0.85 })),
        text(616, 336, 76, 22, '21.0 m', 15, 'accent2', { fontFamily: GROTESK }),
        text(616, 574, 76, 22, '27.0 m', 15, 'accent2', { fontFamily: GROTESK }),
        line(640, 788, 650, 'accent2', 1.1, { opacity: 0.85 }),
        vline(640, 778, 20, 'accent2', 1.1), vline(1290, 778, 20, 'accent2', 1.1),
        text(910, 798, 130, 22, '总长 65.0 m', 15, 'accent2', { align: 'center', fontFamily: GROTESK }),
        line(560, 430, 46, 'accent', 2.5, { opacity: 0.9 }),
        line(560, 442, 46, 'accent', 2.5, { opacity: 0.9 }),
        text(534, 446, 22, 22, 'A', 14, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
        text(608, 446, 22, 22, 'A', 14, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
        text(640, 232, 88, 20, '±0.000', 13, 'accent2', { fontFamily: GROTESK }),
        triangle(632, 226, 9, 12, 'accent2', 50),

        // 指北针与比例尺
        ring(1340, 232, 40, 'accent', 1.5),
        ring(1340, 232, 28, 'accent2', 1, { opacity: 0.55, dash: 'dotted' }),
        triangle(1328, 198, 24, 42, 'accent2', 50),
        text(1312, 150, 56, 28, 'N', 21, 'ink', { align: 'center', fontWeight: 700, fontFamily: GROTESK }),
        ...[0, 1, 2, 3, 4].map((i): El => rect(580 + i * 48, 884, 48, 10, i % 2 === 0 ? 'accent2' : 'accent', { opacity: 0.9 })),
        text(580, 902, 50, 22, '0', 14, 'muted', { fontFamily: GROTESK }),
        text(772, 902, 70, 22, '10 m', 14, 'muted', { fontFamily: GROTESK }),
        text(964, 902, 70, 22, '20 m', 14, 'muted', { fontFamily: GROTESK }),
        text(580, 940, 600, 22, 'SITE PLAN  ·  SCALE 1 : 500  ·  NORTH ↑', 14, 'accent2', { letterSpacing: 2, fontFamily: GROTESK, opacity: 0.8 }),

        // 右侧：功能分区卡片 + 工程图签
        text(1450, 108, 390, 30, '功能分区 / ZONING', 20, 'accent2', { letterSpacing: 3, fontFamily: GROTESK }),
        line(1450, 148, 390, 'accent2', 1.2, { opacity: 0.85 }),
        ...[
            ['A', '公共艺术区', '保留原厂房结构，\n置入展览与社区功能。', 172],
            ['B', '滨水庭院', '打开首层界面，\n形成连续的步行通廊。', 322],
            ['C', '街区更新', '以步行尺度织补街巷，\n延续原有生活肌理。', 472]
        ].flatMap(([no, title, desc, y]): El[] => [
            rect(1450, Number(y), 390, 124, 'surface', { opacity: 0.28, stroke: 'line', strokeWidth: 1.4 }),
            circle(1468, Number(y) + 16, 34, 'accent2', { opacity: 0.16 }),
            text(1468, Number(y) + 24, 34, 22, String(no), 18, 'accent2', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
            text(1518, Number(y) + 18, 300, 30, String(title), 23, 'ink', { fontWeight: 700 }),
            text(1518, Number(y) + 58, 300, 56, String(desc), 17, 'muted', { lineHeight: 1.5 }),
            line(1386, Number(y) + 62, 64, 'accent2', 1.2, { endCap: 'arrowSolid', opacity: 0.7 })
        ]),
        // 标准工程图签
        rect(1450, 700, 390, 250, 'surface', { opacity: 0.9, stroke: 'accent', strokeWidth: 1.6 }),
        line(1450, 760, 390, 'accent', 1.2), line(1450, 830, 390, 'accent', 1.2),
        line(1450, 900, 390, 'accent', 1.2),
        vline(1690, 760, 190, 'accent', 1.2),
        vline(1570, 830, 140, 'accent', 1, { opacity: 0.6 }),
        text(1466, 714, 360, 32, '城市更新 · 概念规划展', 22, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(1466, 776, 210, 26, '图号  UA-2026-04', 16, 'muted', { fontFamily: GROTESK }),
        text(1704, 776, 120, 26, '比例 1:500', 16, 'muted', { fontFamily: GROTESK }),
        text(1466, 844, 100, 24, '设计', 14, 'muted'),
        text(1582, 844, 100, 24, '校对', 14, 'muted'),
        text(1704, 844, 120, 24, '审核', 14, 'muted'),
        text(1466, 874, 100, 24, 'L. CHEN', 14, 'ink', { fontFamily: GROTESK }),
        text(1582, 874, 100, 24, 'Y. WU', 14, 'ink', { fontFamily: GROTESK }),
        text(1704, 874, 120, 24, 'M. ZHOU', 14, 'ink', { fontFamily: GROTESK }),
        text(1466, 916, 210, 26, '日期  2026.12', 16, 'muted', { fontFamily: GROTESK }),
        text(1704, 916, 120, 26, 'REV. 01', 16, 'accent2', { fontFamily: GROTESK, fontWeight: 700 }),
        // 右侧高程标尺
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((i): El => line(1848, 140 + i * 24, i % 4 === 0 ? 18 : 9, 'accent2', 1.5, { opacity: 0.7 })),
        text(1800, 360, 42, 340, '0\n8\n0\n0\nm\nm', 15, 'accent2', { align: 'center', lineHeight: 1.5, fontFamily: GROTESK, opacity: 0.65 })
    ]
};

/* ========================================================================
 * V21 数据大屏 · 暗夜驾驶舱（16:9 · 1920×1080）
 * ===================================================================== */
const dashboard: VectorTemplate = {
    id: 'v-landscape-dashboard', no: 'V21', name: '数据大屏 · 暗夜驾驶舱', en: 'Data Cockpit',
    desc: 'KPI 卡片、折线走势、柱状图与环形仪表盘，暗色科技风数据大屏，一页看懂业务全貌。',
    tags: ['数据大屏', '驾驶舱', '图表', '16:9'],
    group: 'landscape', w: 1920, h: 1080,
    palettes: [
        pal('deepcyan', '深空青蓝', '#071019', '#0d1c2b', '#22d3ee', '#3b82f6', '#e6f4ff', '#7391ad', '#17314a'),
        pal('violetgold', '暗夜紫金', '#0f0a1e', '#1a1233', '#f5b74a', '#a78bfa', '#f5efff', '#9384b8', '#2c2150'),
        pal('greenfluo', '墨绿荧光', '#07130f', '#0e211a', '#4ade80', '#facc15', '#eafff2', '#7fa896', '#1a3a2e')
    ],
    elements: [
        rect(0, 0, 1920, 1080, 'bg'),
        ...dotMatrix(40, 40, 24, 11, 80, 96, 'line', 2, { opacity: 0.55 }),
        // 页眉
        text(60, 34, 800, 62, '增长数据驾驶舱', 50, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(60, 102, 700, 32, '2026 Q4 · 实时业务概览 / LIVE OVERVIEW', 20, 'muted', { letterSpacing: 3, fontFamily: GROTESK }),
        ...[
            ['运营中', 'accent', 1370],
            ['数据实时', 'accent2', 1520],
            ['更新于 20:26', 'muted', 1670]
        ].map(([label, color, x], i): El[] => [
            rect(Number(x), 52, i === 2 ? 190 : 132, 44, 'surface', { radius: 22, stroke: 'line', strokeWidth: 1.5 }),
            circle(Number(x) + 22, 68, 12, String(color), { opacity: color === 'muted' ? 0.7 : 1 }),
            text(Number(x) + 42, 62, i === 2 ? 140 : 90, 28, String(label), 18, color === 'muted' ? 'muted' : 'ink', { letterSpacing: 1 })
        ]).flat(),
        line(60, 146, 1800, 'line', 1.5),

        // 左列 KPI
        rect(60, 176, 470, 188, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        rect(60, 196, 6, 60, 'accent', { radius: 3 }),
        text(92, 196, 300, 30, '年度营收增长', 22, 'muted', { letterSpacing: 1 }),
        text(92, 234, 300, 86, '128%', 72, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
        rect(360, 198, 130, 34, 'accent', { radius: 17, opacity: 0.16 }),
        text(360, 205, 130, 26, '▲ 24.6%', 18, 'accent', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        ...(() => {
            const pts: [number, number][] = [[350, 316], [374, 300], [398, 306], [422, 282], [446, 290], [470, 262], [494, 270], [512, 250]];
            return [
                ...polyline(pts, 'accent2', 2.5),
                ...pts.map(([x, y]): El => circle(x - 4, y - 4, 8, 'accent2'))
            ];
        })(),

        rect(60, 382, 470, 188, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        rect(60, 402, 6, 60, 'accent2', { radius: 3 }),
        text(92, 402, 300, 30, '新增活跃用户', 22, 'muted', { letterSpacing: 1 }),
        text(92, 438, 320, 90, '3.6 万', 70, 'ink', { fontWeight: 700 }),
        text(92, 532, 300, 26, '较上月增长 12.4%', 18, 'accent2'),
        ...[0, 1, 2, 3, 4, 5, 6].map((i): El => rect(360 + i * 22, 540 - [26, 40, 34, 54, 46, 66, 58][i], 12, [26, 40, 34, 54, 46, 66, 58][i], i === 6 ? 'accent' : 'accent2', { radius: 4, opacity: i === 6 ? 1 : 0.45 })),

        // 左列柱状图
        rect(60, 590, 470, 396, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        text(92, 614, 300, 34, '月度活跃趋势', 26, 'ink', { fontWeight: 700 }),
        text(92, 654, 300, 26, '单位：千人次', 17, 'muted'),
        ...[0, 1, 2, 3].map((i): El => line(92, 720 + i * 58, 406, 'line', 1, { opacity: 0.8 })),
        ...[38, 52, 46, 66, 58, 78, 72, 92, 84, 108, 98, 124].map((h, i): El => (
            rect(100 + i * 33, 894 - h * 1.55, 18, h * 1.55, i === 11 ? 'accent' : (i % 3 === 0 ? 'accent2' : 'line'), { radius: 5, opacity: i === 11 ? 1 : 0.85 })
        )),
        ...[0, 3, 6, 9, 11].map((i): El => text(100 + i * 33 - 6, 906, 50, 28, ['1月', '4月', '7月', '10月', '12月'][[0, 3, 6, 9, 11].indexOf(i)], 16, 'muted', { align: 'center' })),
        text(420, 720, 70, 24, '160', 14, 'muted', { align: 'right', fontFamily: GROTESK }),
        text(420, 836, 70, 24, '40', 14, 'muted', { align: 'right', fontFamily: GROTESK }),

        // 中间主折线图
        rect(560, 176, 740, 500, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        text(592, 200, 380, 36, '核心指标走势', 28, 'ink', { fontWeight: 700 }),
        text(592, 242, 400, 26, '访问量 · 转化量 · 留存率', 18, 'muted', { letterSpacing: 1 }),
        ...[
            ['访问量', 'accent'], ['转化量', 'accent2']
        ].map(([label, color], i): El[] => [
            circle(1040 + i * 130, 212, 12, String(color)),
            text(1060 + i * 130, 200, 110, 28, String(label), 18, 'muted')
        ]).flat(),
        ...[0, 1, 2, 3, 4].map((i): El => line(600, 320 + i * 64, 660, 'line', 1, { opacity: 0.85 })),
        ...(() => {
            const pts: [number, number][] = [[612, 520], [690, 486], [770, 500], [850, 438], [930, 460], [1010, 392], [1090, 416], [1170, 354], [1240, 372]];
            return [
                ...pts.map(([x, y]): El => rect(x - 10, y, 20, 576 - y, 'accent', { radius: 6, opacity: 0.14 })),
                ...polyline(pts, 'accent', 4),
                ...pts.map(([x, y]): El => circle(x - 6, y - 6, 12, 'bg')),
                ...pts.map(([x, y]): El => circle(x - 4, y - 4, 8, 'accent')),
                ...polyline([[612, 540], [690, 520], [770, 528], [850, 496], [930, 512], [1010, 470], [1090, 486], [1170, 444], [1240, 456]], 'accent2', 3, { opacity: 0.9 })
            ];
        })(),
        ...[['1月', 612], ['3月', 770], ['5月', 930], ['7月', 1090], ['9月', 1240]].map(([label, x]): El => text(Number(x) - 30, 592, 60, 26, String(label), 16, 'muted', { align: 'center' })),

        // 中下渠道进度
        rect(560, 700, 740, 286, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        text(592, 724, 380, 34, '渠道贡献占比', 26, 'ink', { fontWeight: 700 }),
        ...[
            ['自然搜索', 0.82, 'accent'], ['内容推荐', 0.66, 'accent2'], ['社群分享', 0.48, 'accent'], ['直接访问', 0.34, 'accent2']
        ].flatMap(([label, pct, color], i): El[] => {
            const y = 782 + i * 48;
            return [
                text(592, y, 150, 30, String(label), 20, 'muted'),
                ...progressBar(760, y + 4, 380, 20, Number(pct), 'line', String(color), 10),
                text(1160, y, 110, 30, Math.round(Number(pct) * 100) + '%', 20, 'ink', { align: 'right', fontFamily: GROTESK, fontWeight: 700 })
            ];
        }),

        // 右列环形仪表
        rect(1340, 176, 520, 440, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        text(1372, 200, 380, 34, '年度目标完成度', 26, 'ink', { fontWeight: 700 }),
        text(1760, 204, 70, 28, '2026', 18, 'muted', { align: 'right', fontFamily: GROTESK }),
        ring(1600, 396, 118, 'line', 22),
        ...arc(1600, 396, 118, 0, 273.6, 'accent', 22),
        ...arc(1600, 396, 88, 0, 216, 'accent2', 10, { opacity: 0.95 }),
        ...dotMatrix(1456, 300, 2, 2, 16, 16, 'accent2', 4, { opacity: 0.6 }),
        text(1520, 350, 160, 72, '76%', 56, 'ink', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        text(1500, 430, 200, 28, '已完成 · 持续增长', 18, 'muted', { align: 'center' }),
        ...[
            ['季度目标', '达标 24 / 32', 'accent'],
            ['同比增长', '+18.6%', 'accent2']
        ].flatMap(([label, value, color], i): El[] => {
            const y = 542 + i * 34;
            return [
                circle(1400, y + 10, 10, String(color)),
                text(1420, y, 180, 28, String(label), 19, 'muted'),
                text(1660, y, 170, 28, String(value), 19, 'ink', { align: 'right', fontWeight: 600 })
            ];
        }),

        // 右下核心渠道
        rect(1340, 640, 520, 346, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
        text(1372, 664, 380, 34, '核心渠道表现', 26, 'ink', { fontWeight: 700 }),
        ...[
            ['短视频', 0.92, 'accent'], ['图文笔记', 0.78, 'accent2'], ['直播', 0.64, 'accent'], ['搜索', 0.52, 'accent2']
        ].flatMap(([label, pct, color], i): El[] => {
            const y = 724 + i * 60;
            return [
                text(1372, y, 120, 30, String(label), 20, 'ink'),
                ...progressBar(1500, y + 6, 220, 18, Number(pct), 'line', String(color), 9),
                text(1740, y, 90, 30, String(Math.round(Number(pct) * 100)), 21, 'ink', { align: 'right', fontFamily: GROTESK, fontWeight: 700 })
            ];
        }),
        text(1372, 956, 460, 24, '数据为演示占位 · 可直接修改文字与数值', 15, 'muted', { opacity: 0.8 }),

        // 页脚
        line(60, 1006, 1800, 'line', 1.5),
        text(60, 1020, 600, 30, 'DATA COCKPIT · 实时业务概览', 18, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        ...perforation(1000, 1036, 420, 18, 4, 'accent2', false, { opacity: 0.55 }),
        text(1460, 1020, 400, 30, 'PAGE 01 / 04 · 2026 Q4', 18, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V22 艺术展览 · 宽幅主视觉（16:9 · 1920×1080）
 * ===================================================================== */
const exhibition: VectorTemplate = {
    id: 'v-landscape-exhibition', no: 'V22', name: '艺术展览 · 宽幅主视觉', en: 'Art Exhibition',
    desc: '大色块几何构成、超大衬线标题与三栏展讯，像美术馆主视觉墙一样克制又有力量。',
    tags: ['艺术展', '主视觉', '几何', '16:9'],
    group: 'landscape', w: 1920, h: 1080,
    palettes: [
        pal('gallery', '画廊米白', '#ece7dc', '#f4f0e7', '#e34b2f', '#1f3d8c', '#171614', '#7c766c', '#d4ccbd'),
        pal('night', '午夜展厅', '#111214', '#1b1c20', '#ff5c39', '#7c9cff', '#f1eee7', '#8d8f97', '#2c2e34'),
        pal('forest', '森绿艺廊', '#e6ece4', '#f3f7f1', '#d64c2f', '#2f5d4a', '#1a231d', '#6f7d73', '#cbd8cd')
    ],
    elements: [
        rect(0, 0, 1920, 1080, 'bg'),
        ...dotMatrix(80, 70, 22, 1, 82, 0, 'line', 2.5, { opacity: 0.7 }),
        text(90, 100, 900, 34, 'CONTEMPORARY ART EXHIBITION · 2026', 22, 'ink', { letterSpacing: 6, fontFamily: GROTESK }),
        text(1230, 100, 600, 34, 'EXHIBITION 04 / 城市美术馆', 22, 'muted', { align: 'right', letterSpacing: 4 }),
        line(90, 152, 1740, 'ink', 2.5),
        // 左侧标题
        text(90, 190, 660, 370, '形与\n无形', 156, 'ink', { fontFamily: SERIF, fontWeight: 700, lineHeight: 1.1 }),
        text(90, 556, 620, 38, 'BETWEEN FORM AND VOID', 27, 'accent', { letterSpacing: 10, fontFamily: GROTESK, fontWeight: 700 }),
        line(90, 620, 120, 'ink', 5),
        text(90, 652, 480, 86, '当形体退去，留下的是感知；\n当边界消融，空间开始呼吸。', 25, 'muted', { lineHeight: 1.55 }),

        // 右侧几何主视觉
        ring(1090, 440, 340, 'accent2', 2.5, { opacity: 0.75 }),
        ring(1090, 440, 300, 'accent2', 1, { opacity: 0.4, dash: 'dashed' }),
        circle(780, 160, 560, 'accent'),
        circle(1010, 360, 240, 'surface'),
        ring(1010, 360, 96, 'accent2', 3),
        circle(1070, 420, 44, 'accent2'),
        vline(1340, 160, 600, 'accent2', 34),
        vline(1394, 200, 480, 'accent2', 12, { opacity: 0.55 }),
        triangle(1220, 500, 340, 300, 'accent2', 36, { opacity: 0.92 }),
        triangle(1250, 560, 240, 210, 'surface', 36, { opacity: 0.9 }),
        star(1410, 240, 240, 'none', 16, 54, { stroke: 'ink', strokeWidth: 2 }),
        ...dotMatrix(1580, 260, 5, 9, 28, 28, 'accent2', (c, r) => 6 + ((c + r) % 4) * 2.5, { opacity: 0.85 }),
        line(780, 740, 880, 'ink', 8),
        ...perforation(780, 766, 880, 28, 5, 'ink', false, { opacity: 0.5 }),
        text(1540, 760, 280, 32, 'FIG. 01 / 圆与方', 18, 'muted', { letterSpacing: 3, fontFamily: GROTESK }),
        // 主视觉注解
        text(1600, 628, 220, 28, '① 圆 · 无限', 17, 'ink', { letterSpacing: 2 }),
        text(1600, 662, 220, 28, '② 线 · 秩序', 17, 'ink', { letterSpacing: 2 }),
        text(1600, 696, 220, 28, '③ 面 · 留白', 17, 'ink', { letterSpacing: 2 }),

        // 左下列表
        ...[
            ['01', '形体的边界'], ['02', '色彩的留白'], ['03', '空间的回声'], ['04', '时间的折面']
        ].flatMap(([no, label], i): El[] => {
            const y = 782 + i * 34;
            return [
                text(90, y, 50, 28, no, 18, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
                text(140, y, 300, 28, label, 19, 'ink', { letterSpacing: 2 }),
                line(90, y + 30, 400, 'line', 1)
            ];
        }),

        // 底部展讯
        line(90, 930, 1740, 'ink', 2),
        ...[
            ['展期 / DATE', '2026.03.08 — 06.20', '周二至周日 10:00 — 18:00'],
            ['地点 / VENUE', '城市美术馆 · 一号展厅', '城市文化广场东侧'],
            ['票务 / TICKET', '早鸟票 ¥ 45 / 全价 ¥ 68', '学生与长者半价 · 周一闭馆']
        ].flatMap(([label, main, sub], i): El[] => {
            const x = 90 + i * 590;
            return [
                text(x, 954, 400, 26, label, 17, 'accent', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
                text(x, 988, 540, 40, main, 30, 'ink', { fontWeight: 700 }),
                text(x, 1034, 540, 26, sub, 18, 'muted')
            ];
        }),
        rect(1644, 990, 186, 48, 'accent'),
        text(1644, 1001, 186, 28, '立即购票 →', 22, '#ffffff', { align: 'center', fontWeight: 700, letterSpacing: 2 }),
        ...cornerMarks(34, 34, 1852, 1012, 26, 'ink', 2)
    ]
};

/* ========================================================================
 * V23 电影感 · 宽银幕字幕（16:9 · 1920×1080）
 * ===================================================================== */
const cinema: VectorTemplate = {
    id: 'v-landscape-cinema', no: 'V23', name: '电影感 · 宽银幕字幕', en: 'Cinematic Frame',
    desc: '上下遮幅、胶片齿孔、月轮剪影与电影字幕排版，一张自带故事感的宽银幕主视觉。',
    tags: ['电影', '宽银幕', '字幕', '16:9'],
    group: 'landscape', w: 1920, h: 1080,
    palettes: [
        pal('mono', '黑白胶片', '#0b0b0c', '#141415', '#e8e3d8', '#9c9a93', '#f5f2ea', '#7d7b76', '#262628'),
        pal('warm', '暖调胶片', '#120e0a', '#1c1610', '#e9c689', '#c96f45', '#f5ead8', '#99897a', '#2e251d'),
        pal('cool', '冷调悬疑', '#081018', '#0e1a26', '#a9d6e5', '#4f8fb0', '#e6f1f6', '#7d95a4', '#1c2e3d')
    ],
    elements: [
        rect(0, 0, 1920, 1080, 'bg'),
        ...dotMatrix(110, 140, 30, 8, 56, 56, 'ink', (c, r) => (c * 5 + r * 3) % 7 === 0 ? 3 : 2, { opacity: 0.25 }),
        // 氛围光
        { type: 'light', x: 1020, y: 140, w: 700, h: 700, lightKind: 'point', lightMood: 'sun', lightIntensity: 42, lightFeather: 80, lightBlend: 'screen' },
        { type: 'light', x: 140, y: 380, w: 520, h: 520, lightKind: 'point', lightMood: 'moon', lightIntensity: 34, lightFeather: 84, lightBlend: 'screen' },
        // 月轮
        ring(1450, 320, 122, 'accent', 1.5, { opacity: 0.55 }),
        circle(1340, 210, 220, 'accent', { opacity: 0.92 }),
        ring(1450, 320, 154, 'accent2', 1, { opacity: 0.32, dash: 'dotted' }),
        ...dotMatrix(1500, 170, 3, 4, 28, 28, 'accent2', 3, { opacity: 0.5 }),
        // 远山与地面
        triangle(0, 540, 540, 180, 'surface', 62, { opacity: 0.95 }),
        triangle(1400, 560, 520, 160, 'surface', 38, { opacity: 0.95 }),
        triangle(240, 620, 380, 110, 'surface', 55, { opacity: 0.8 }),
        rect(0, 716, 1920, 268, 'surface'),
        line(0, 716, 1920, 'accent2', 1.5, { opacity: 0.45 }),
        // 标题
        text(360, 396, 1200, 32, 'A FILM ABOUT LIGHT AND SILENCE', 22, 'accent2', { align: 'center', letterSpacing: 10, fontFamily: GROTESK }),
        text(160, 440, 1600, 172, '长夜将尽', 144, 'ink', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 18, lineHeight: 1.12 }),
        line(700, 650, 220, 'accent2', 1.5, { opacity: 0.7 }),
        line(1000, 650, 220, 'accent2', 1.5, { opacity: 0.7 }),
        diamond(960, 650, 12, 'accent'),
        text(460, 670, 1000, 56, 'BEFORE THE DAWN', 40, 'accent2', { align: 'center', letterSpacing: 18, fontFamily: PLAYFAIR }),
        // 演职员表
        ...[
            ['导演', '林序'], ['摄影', '周野'], ['音乐', '沈听'], ['主演', '许清']
        ].flatMap(([role, name], i): El[] => {
            const x = 240 + i * 380;
            return [
                text(x, 796, 300, 26, role, 18, 'accent2', { align: 'center', letterSpacing: 6, opacity: 0.85 }),
                text(x, 830, 300, 42, name, 30, 'ink', { align: 'center', fontFamily: SERIF, letterSpacing: 4 }),
                vline(x + 358, 804, 58, 'accent2', 1, { opacity: 0.35 })
            ];
        }),
        text(460, 920, 1000, 36, '有些光，只为照亮沉默的人。', 26, 'ink', { align: 'center', fontFamily: KAI, opacity: 0.85, letterSpacing: 4 }),

        // 胶片齿孔
        ...sprockets(56, 136, 19, 44, 16, 22, 'line', { opacity: 0.85 }),
        ...sprockets(1848, 136, 19, 44, 16, 22, 'line', { opacity: 0.85 }),

        // 上下遮幅
        rect(0, 0, 1920, 96, '#050505'),
        rect(0, 984, 1920, 96, '#050505'),
        text(60, 38, 600, 26, 'FRAME 01 · 2.39 : 1', 17, '#8b8b86', { letterSpacing: 4, fontFamily: GROTESK }),
        text(1320, 38, 540, 26, 'SCENE 07 / TAKE 03', 17, '#8b8b86', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        text(60, 1020, 900, 26, 'A FILM ABOUT LIGHT AND SILENCE', 17, '#8b8b86', { letterSpacing: 4, fontFamily: GROTESK }),
        text(1320, 1020, 540, 26, '2026 / 118 MIN', 17, '#8b8b86', { align: 'right', letterSpacing: 4, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V24 科技峰会 · 透视网格（16:9 · 1920×1080）
 * ===================================================================== */
const summit: VectorTemplate = {
    id: 'v-landscape-summit', no: 'V24', name: '科技峰会 · 透视网格', en: 'Future Summit',
    desc: '透视地平线、扫描圆环与暗色议程卡片，霓虹青紫撞色，打造未来感科技峰会主视觉。',
    tags: ['科技峰会', '透视网格', '未来感', '16:9'],
    group: 'landscape', w: 1920, h: 1080,
    palettes: [
        pal('cyber', '赛博紫青', '#0a0d1a', '#111a33', '#22d3ee', '#a855f7', '#eef6ff', '#7f90b5', '#1e2a4a'),
        pal('aurora', '极光绿蓝', '#061410', '#0c241d', '#5eead4', '#60a5fa', '#ecfdf5', '#7aa89b', '#173b32'),
        pal('neon', '日落霓虹', '#160b1c', '#27122f', '#ff7a59', '#ffd166', '#fff3ea', '#b291bb', '#3b2047')
    ],
    elements: [
        rect(0, 0, 1920, 1080, 'bg'),
        // 星空与透视网格
        ...dotMatrix(80, 60, 26, 4, 68, 64, 'ink', (c, r) => (c * 3 + r * 5) % 5 === 0 ? 4 : 2, { opacity: 0.45 }),
        ...Array.from({ length: 13 }, (_, i) => 240 + i * 120).flatMap((x): El[] => [
            segment(960, 566, x, 1080, 'accent', 1.5, { opacity: 0.28 })
        ]),
        ...[566, 592, 628, 678, 742, 824, 930, 1074].map((y, i): El => line(0, y, 1920, 'accent', i === 0 ? 2.5 : 1.5, { opacity: i === 0 ? 0.6 : 0.26 })),
        { type: 'light', x: 690, y: 120, w: 540, h: 540, lightKind: 'point', lightMood: 'cyber', lightIntensity: 75, lightFeather: 80, lightBlend: 'screen' },
        // 扫描圆环
        circle(780, 240, 360, 'accent', { opacity: 0.08 }),
        ring(960, 420, 200, 'accent', 3),
        ring(960, 420, 250, 'accent2', 1.5, { opacity: 0.45, dash: 'dashed' }),
        ring(960, 420, 150, 'accent2', 1, { opacity: 0.55 }),
        ring(960, 420, 300, 'accent', 1, { opacity: 0.22, dash: 'dotted' }),
        ...[300, 344, 388, 432, 476, 520].map((y): El =>
            rect(774, y, 372, y === 432 ? 8 : 4, 'bg', { opacity: 0.85 })
        ),
        circle(960 - 10, 420 - 10, 20, 'accent2'),
        ...rays(960, 420, 260, 320, 24, 'accent', 1.5, { opacity: 0.35 }, -180, 180),

        // 页眉
        text(110, 52, 760, 34, 'FUTURE SUMMIT · 2026', 24, 'accent', { letterSpacing: 8, fontFamily: GROTESK, fontWeight: 700 }),
        text(1080, 52, 730, 34, 'TECHNOLOGY / DESIGN / CULTURE', 20, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(110, 104, 1700, 'line', 1.5),
        // 主标题
        text(110, 134, 720, 300, 'FUTURE\nSUMMIT', 130, 'ink', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.04 }),
        text(112, 444, 620, 64, '未来科技峰会', 50, 'ink', { fontWeight: 700, letterSpacing: 4 }),
        line(112, 524, 80, 'accent', 4),
        text(112, 548, 560, 64, '让想象先一步抵达现场', 28, 'muted', { letterSpacing: 2 }),

        // 左下日期与按钮
        text(110, 770, 700, 100, '2026.09.18', 92, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
        text(112, 884, 620, 34, '城市会展中心 · 主会场 / 09:00 — 18:00', 26, 'muted', { letterSpacing: 1 }),
        rect(110, 946, 280, 64, 'accent', { radius: 32 }),
        text(110, 964, 280, 30, '立即预约席位 →', 24, 'bg', { align: 'center', fontWeight: 700, letterSpacing: 2 }),
        text(420, 962, 380, 30, '早鸟票 ¥ 199 起', 22, 'accent2', { letterSpacing: 2 }),

        // 右侧议程卡
        rect(1400, 160, 410, 540, 'surface', { radius: 24, stroke: 'line', strokeWidth: 1.5, shadow: { x: 0, y: 18, blur: 44, color: '#000000', opacity: 0.35 } }),
        text(1432, 188, 300, 34, 'AGENDA / 议程', 24, 'accent', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        line(1432, 236, 346, 'line', 1.5),
        ...[
            ['09:30', '开幕演讲', '重新想象人与工具的关系'],
            ['11:00', '设计未来', '从界面到空间的新表达'],
            ['14:00', '技术前沿', '原生矢量与实时渲染'],
            ['16:00', '圆桌对话', '创造力会被如何放大']
        ].flatMap(([time, title, desc], i): El[] => {
            const y = 262 + i * 102;
            return [
                circle(1444, y + 10, 10, i === 1 ? 'accent2' : 'accent'),
                text(1470, y - 2, 90, 28, time, 19, 'accent2', { fontFamily: GROTESK, fontWeight: 700 }),
                text(1560, y - 6, 230, 38, title, 27, 'ink', { fontWeight: 700 }),
                text(1470, y + 40, 320, 30, desc, 19, 'muted'),
                ...(i < 3 ? [line(1470, y + 84, 308, 'line', 1, { opacity: 0.85 })] : [])
            ];
        }),

        // 细节标注
        text(1620, 716, 220, 28, 'LIVE / 主论坛', 17, 'ink', { align: 'right', letterSpacing: 3, fontFamily: GROTESK, opacity: 0.85 }),
        ...cornerMarks(40, 40, 1840, 1000, 30, 'accent', 2),
        ...perforation(110, 700, 300, 20, 4, 'accent2', false, { opacity: 0.55 }),
        text(420, 688, 200, 24, 'HORIZON 2026', 15, 'muted', { letterSpacing: 4, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V25 极简奢牌 · 材质封面（16:9 · 1920×1080）
 * ===================================================================== */
const luxury: VectorTemplate = {
    id: 'v-landscape-luxury', no: 'V25', name: '极简奢牌 · 材质封面', en: 'Minimal Luxury',
    desc: '大留白、细金线边框与对称花瓣徽记，衬线大字配低饱和色，高级品牌提案与发布会封面。',
    tags: ['极简', '奢华', '品牌提案', '16:9'],
    group: 'landscape', w: 1920, h: 1080,
    palettes: [
        pal('ivory', '象牙金', '#efeae0', '#f8f5ee', '#b08d4f', '#2a2620', '#1e1b17', '#8b8375', '#ddd5c5'),
        pal('obsidian', '曜石金', '#141311', '#1d1b18', '#c9a45c', '#efe2c2', '#f2ebdd', '#9b9385', '#302c26'),
        pal('jade', '松石银', '#e7eceb', '#f4f8f7', '#4f7d78', '#1e2c2b', '#162322', '#7c8c8a', '#d0dcda')
    ],
    elements: [
        rect(0, 0, 1920, 1080, 'bg'),
        ...[90, 180, 270, 360, 450, 540, 630, 720, 810, 900, 990, 1080, 1170, 1260, 1350, 1440, 1530, 1620, 1710, 1800].map((x): El => vline(x, 0, 1080, 'line', 1, { opacity: 0.45 })),
        rect(48, 48, 1824, 984, 'none', { stroke: 'accent', strokeWidth: 1.5, opacity: 0.85 }),
        rect(64, 64, 1792, 952, 'none', { stroke: 'accent2', strokeWidth: 1, opacity: 0.35 }),
        ...cornerMarks(84, 84, 1752, 912, 34, 'accent', 2),
        { type: 'light', x: 1040, y: 220, w: 560, h: 560, lightKind: 'point', lightMood: 'sun', lightIntensity: 22, lightFeather: 82, lightBlend: 'screen' },

        // 左侧文案
        text(134, 148, 700, 34, 'ATELIER SERIES · 2026', 22, 'accent', { letterSpacing: 8, fontFamily: GROTESK, fontWeight: 700 }),
        line(134, 204, 84, 'accent', 3),
        text(130, 238, 760, 380, '恒久\n之美', 156, 'ink', { fontFamily: SERIF, fontWeight: 700, lineHeight: 1.12 }),
        text(134, 640, 700, 42, '材质、光影与时间的对话', 34, 'muted', { letterSpacing: 3 }),
        line(134, 712, 540, 'line', 1.5),
        ...[
            ['01', '克制线条 · 精密比例'],
            ['02', '低饱和色 · 细腻层次'],
            ['03', '留白呼吸 · 高级质感']
        ].flatMap(([no, label], i): El[] => [
            text(134, 742 + i * 52, 50, 30, no, 20, 'accent2', { fontFamily: GROTESK, fontWeight: 700 }),
            text(190, 738 + i * 52, 460, 36, label, 26, 'ink', { letterSpacing: 2 }),
            diamond(612, 758 + i * 52, 10, 'accent')
        ]),
        // 左下角信息
        text(134, 948, 600, 30, 'EDITION 01 / 03 · 全部图形可编辑', 20, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        text(1640, 896, 190, 76, 'N° 01\n2026', 22, 'muted', { align: 'right', lineHeight: 1.5, fontFamily: GROTESK, letterSpacing: 2 }),

        // 右侧徽记
        circle(1020, 240, 560, 'surface', { shadow: { x: 0, y: 24, blur: 70, color: '#000000', opacity: 0.18 } }),
        ring(1300, 520, 280, 'accent', 2),
        ring(1300, 520, 240, 'accent2', 1, { opacity: 0.45 }),
        ring(1300, 520, 170, 'accent', 1.5, { opacity: 0.75 }),
        ...orbit(1300, 520, 150, 12, 70, 190, 'accent', { opacity: 0.24 }, 0, 90),
        ...orbit(1300, 520, 90, 8, 40, 120, 'accent2', { opacity: 0.4 }, 22.5, 90),
        ...orbit(1300, 520, 312, 36, 6, 6, 'accent2', { opacity: 0.72 }, 0, 0),
        circle(1240, 460, 120, 'accent'),
        star(1260, 480, 80, 'bg', 8, 44),
        vline(1020, 230, 580, 'accent', 1, { opacity: 0.5 }),
        vline(1580, 230, 580, 'accent', 1, { opacity: 0.5 }),
        line(1020, 230, 560, 'accent', 1, { opacity: 0.5 }),
        line(1020, 790, 560, 'accent', 1, { opacity: 0.5 }),
        ...dotMatrix(1650, 150, 4, 4, 24, 24, 'accent', 4, { opacity: 0.55 }),
        text(1110, 844, 380, 34, 'FORM · LIGHT · TIME', 20, 'accent', { align: 'center', letterSpacing: 7, fontFamily: GROTESK, fontWeight: 700 }),
        ...perforation(1300, 906, 180, 18, 4, 'accent', false, { opacity: 0.65 })
    ]
};

export const LANDSCAPE_TEMPLATES: VectorTemplate[] = [
    blueprint, dashboard, exhibition, cinema, summit, luxury
];
