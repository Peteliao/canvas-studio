/* 高设计感原生矢量模板 · 社媒 / 电商（3:4 与 1:1） */
import { QR_DEMO_URL } from './qr-core';
import type { VectorTemplate } from './template-core';
import type { El } from './template-vector-kit';
import {
    DISPLAY, FRAUNCES, GROTESK, KAI, PLAYFAIR, SERIF,
    arc, barcode, circle, cornerMarks, diamond, dotMatrix, dotWave,
    ellipse, line, orbit, pal, perforation, rays, rect,
    ring, star, text, triangle, vline
} from './template-vector-kit';

/* ========================================================================
 * V13 新中式 · 山水留白（3:4 · 1242×1660）
 * ===================================================================== */
const shanshui: VectorTemplate = {
    id: 'v-social-shanshui', no: 'V13', name: '新中式 · 山水留白', en: 'Ink Landscape',
    desc: '宣纸点阵、朱砂落日与层叠远山，竖排宋体标题配朱印与扫码区，东方留白的雅致质感。',
    tags: ['新中式', '国风', '山水', '3:4'],
    group: 'social', w: 1242, h: 1660,
    palettes: [
        pal('xuan', '宣纸朱砂', '#f3ede1', '#fbf8f1', '#b23a2a', '#c9a45c', '#1f1c18', '#7d756a', '#d9cfbe'),
        pal('inkjade', '墨青月白', '#eef1ee', '#f8faf7', '#2f4a44', '#8fa89b', '#182220', '#6b7872', '#cfd9d2'),
        pal('obsidian', '玄夜流金', '#161513', '#1f1d19', '#c9a45c', '#e6c97f', '#f3ede1', '#9c9488', '#2e2a24')
    ],
    elements: [
        rect(0, 0, 1242, 1660, 'bg'),
        ...dotMatrix(96, 86, 24, 1, 46, 0, 'line', 2.5, { opacity: 0.65 }),
        rect(48, 48, 1146, 1564, 'none', { stroke: 'accent2', strokeWidth: 2.5 }),
        rect(66, 66, 1110, 1528, 'none', { stroke: 'line', strokeWidth: 1.5 }),
        ...cornerMarks(84, 84, 1074, 1492, 34, 'accent2', 2),
        text(112, 104, 620, 42, '东方美学 · 视觉提案', 24, 'muted', { letterSpacing: 6 }),
        text(820, 106, 310, 36, 'NO. 03 / 2026', 22, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(112, 158, 1018, 'line', 1.5),

        // 朱砂落日与光晕
        circle(838, 212, 236, 'accent', { opacity: 0.92 }),
        ring(956, 330, 146, 'accent2', 1.5, { opacity: 0.55 }),
        ring(956, 330, 164, 'accent2', 1, { opacity: 0.32, dash: 'dotted' }),
        ...dotMatrix(112, 224, 4, 4, 26, 26, 'accent2', (c, r) => 4 + ((c + r) % 3) * 2, { opacity: 0.5 }),

        // 层叠远山
        triangle(110, 606, 530, 430, 'accent', 22, { opacity: 0.18 }),
        triangle(330, 548, 610, 488, 'ink', 68, { opacity: 0.15 }),
        triangle(650, 646, 478, 390, 'accent2', 42, { opacity: 0.34 }),
        triangle(110, 606, 530, 430, 'none', 22, { stroke: 'accent', strokeWidth: 1.5, opacity: 0.35 }),
        triangle(650, 646, 478, 390, 'none', 42, { stroke: 'accent2', strokeWidth: 1.2, opacity: 0.42 }),
        line(150, 850, 330, 'bg', 3, { opacity: 0.82 }),
        line(560, 900, 260, 'bg', 2.5, { opacity: 0.72 }),
        line(820, 848, 230, 'bg', 2.5, { opacity: 0.68 }),
        line(250, 968, 420, 'bg', 2, { opacity: 0.55 }),

        // 竖排主题
        text(126, 372, 200, 780, '山\n水\n有\n清\n音', 126, 'ink', { fontFamily: SERIF, fontWeight: 700, lineHeight: 1.16 }),
        text(346, 412, 46, 480, '东\n方\n美\n学\n生\n活\n提\n案', 26, 'muted', { fontFamily: KAI, align: 'center', lineHeight: 1.7 }),
        rect(338, 900, 68, 68, 'accent', { radius: 5 }),
        text(338, 914, 68, 46, '雅', 36, '#ffffff', { align: 'center', fontFamily: SERIF, fontWeight: 700 }),
        ...perforation(418, 412, 300, 24, 4, 'accent2', true, { opacity: 0.5 }),
        text(420, 730, 300, 38, '卷三 · 留白与呼吸', 24, 'muted', { fontFamily: SERIF, letterSpacing: 2 }),

        // 底部文案与二维码
        line(112, 1140, 1018, 'line', 1.5),
        diamond(629, 1140, 14, 'accent'),
        text(112, 1168, 720, 200, '在留白处\n看见丰盛', 74, 'ink', { fontFamily: SERIF, fontWeight: 700, lineHeight: 1.26 }),
        text(112, 1360, 700, 34, 'LESS IS MORE · EASTERN AESTHETICS', 20, 'muted', { letterSpacing: 5, fontFamily: GROTESK }),
        text(112, 1410, 620, 120, '以一处留白安放目光，以一纸墨色收拢时间。\n东方审美从不喧哗，却在无声处最动人。', 27, 'muted', { lineHeight: 1.55 }),
        rect(880, 1252, 230, 230, 'surface', { radius: 12, stroke: 'line', strokeWidth: 1.5 }),
        rect(892, 1264, 206, 206, 'none', { stroke: 'accent2', strokeWidth: 1, opacity: 0.6 }),
        { type: 'qr', x: 904, y: 1276, w: 182, h: 182, qrText: QR_DEMO_URL, qrDark: 'ink' },
        text(850, 1496, 290, 36, '扫码阅读完整提案', 22, 'muted', { align: 'center' }),
        line(112, 1546, 1018, 'line', 1.5),
        text(112, 1562, 620, 34, '东方美学特辑 · 留白与呼吸', 20, 'muted', { letterSpacing: 2 }),
        text(920, 1562, 210, 34, '01 / 05', 20, 'muted', { align: 'right', fontFamily: GROTESK, letterSpacing: 3 })
    ]
};

/* ========================================================================
 * V14 瑞士国际主义 · 字体秩序（3:4 · 1242×1660）
 * ===================================================================== */
const swiss: VectorTemplate = {
    id: 'v-social-swiss', no: 'V14', name: '瑞士国际主义 · 字体秩序', en: 'Swiss Typographic',
    desc: '十二栏网格、巨型数字与无衬线大字，红黑撞色和严格对齐，把秩序感做成主视觉。',
    tags: ['瑞士风格', '字体', '网格', '3:4'],
    group: 'social', w: 1242, h: 1660,
    palettes: [
        pal('redwhite', '国际红黑白', '#f2efe8', '#ffffff', '#e03c31', '#1b1b1b', '#161616', '#6d6a63', '#d8d2c6'),
        pal('bluegrid', '蓝白网格', '#eef1f6', '#ffffff', '#1f4fd8', '#0f1c3f', '#101827', '#66708a', '#d5dbe8'),
        pal('neonblack', '黑底荧光', '#111111', '#1b1b1b', '#d8ff3e', '#f5f2ea', '#f5f2ea', '#8f8d86', '#2c2c2c')
    ],
    elements: [
        rect(0, 0, 1242, 1660, 'bg'),
        ...[80, 170, 260, 350, 440, 530, 620, 710, 800, 890, 980, 1070, 1160].map((x): El => vline(x, 80, 1500, 'line', 1, { opacity: 0.55 })),
        ...[160, 320, 480, 640, 800, 960, 1120, 1280, 1440].map((y): El => line(80, y, 1082, 'line', 1, { opacity: 0.55 })),
        rect(0, 0, 1242, 16, 'accent'),
        text(80, 72, 760, 34, 'INTERNATIONAL TYPOGRAPHIC STYLE', 22, 'ink', { letterSpacing: 5, fontFamily: GROTESK }),
        text(830, 72, 332, 34, 'GRID SYSTEM · 12 COLUMNS', 20, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),

        text(72, 140, 720, 480, '26', 430, 'accent', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.05 }),
        circle(900, 180, 260, 'accent2'),
        rect(880, 300, 320, 10, 'accent'),
        text(900, 258, 260, 50, 'SWISS', 38, '#ffffff', { align: 'center', letterSpacing: 8, fontFamily: GROTESK, fontWeight: 700 }),
        text(900, 314, 260, 34, 'TYPE / GRID', 20, '#ffffff', { align: 'center', letterSpacing: 4, fontFamily: GROTESK, opacity: 0.82 }),
        line(80, 610, 1082, 'ink', 8),
        text(80, 634, 520, 30, 'DESIGN SYSTEM · 2026 EDITION', 20, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),

        ...[
            ['01', '网格', '用十二栏划分信息，\n让每一行都有归处。'],
            ['02', '字体', '字号、字重与字距，\n构成无声的层级。'],
            ['03', '秩序', '少即是多，\n克制让重点更清晰。']
        ].flatMap(([no, title, desc], i): El[] => {
            const x = 80 + i * 370;
            return [
                text(x, 690, 120, 70, no, 54, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
                line(x, 768, 320, 'ink', 2),
                text(x, 788, 300, 56, title, 38, 'ink', { fontWeight: 700 }),
                text(x, 848, 320, 80, desc, 24, 'muted', { lineHeight: 1.5 })
            ];
        }),
        ...dotMatrix(1020, 672, 5, 4, 28, 28, 'accent', (c) => 8 + c * 2.4),
        rect(80, 964, 640, 88, 'accent'),
        text(112, 986, 580, 50, 'ORDER / 秩序', 40, '#ffffff', { fontWeight: 700, letterSpacing: 8, fontFamily: GROTESK }),
        text(760, 990, 400, 42, 'Less, but better.', 26, 'ink', { align: 'right', fontFamily: FRAUNCES }),

        text(80, 1092, 1080, 250, 'FORM\nFOLLOWS', 118, 'ink', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.02 }),
        text(80, 1332, 1080, 130, 'FUNCTION', 118, 'accent', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.02 }),
        ...dotMatrix(930, 1332, 5, 3, 30, 30, 'ink', 6, { opacity: 0.22 }),
        line(80, 1500, 1082, 'ink', 3),
        text(80, 1520, 760, 34, 'DESIGN IS THINKING MADE VISUAL', 22, 'ink', { letterSpacing: 4, fontFamily: GROTESK }),
        text(930, 1520, 232, 34, 'P. 01 — 12', 22, 'ink', { align: 'right', fontFamily: GROTESK, letterSpacing: 2 }),
        ...cornerMarks(36, 36, 1170, 1588, 26, 'ink', 3)
    ]
};

/* ========================================================================
 * V15 包豪斯 · 几何构成（1:1 · 1080×1080）
 * ===================================================================== */
const bauhaus: VectorTemplate = {
    id: 'v-social-bauhaus', no: 'V15', name: '包豪斯 · 几何构成', en: 'Bauhaus Geometry',
    desc: '圆、方、三角与三原色在网格里碰撞，大字号中文宣言配编号注解，经典现代主义海报。',
    tags: ['包豪斯', '几何', '现代主义', '1:1'],
    group: 'social', w: 1080, h: 1080,
    palettes: [
        pal('primary', '原色宣言', '#f2e8d5', '#fbf5e8', '#d63a2f', '#2155a8', '#1c1a17', '#786f60', '#d9cdb8'),
        pal('night', '包豪斯夜', '#141414', '#1e1e1e', '#f0543f', '#3f7be8', '#f2e8d5', '#99948a', '#2e2e2e'),
        pal('muted', '莫兰迪构成', '#e8e2d6', '#f3eee4', '#c96a4b', '#5b7c8d', '#262421', '#7d776c', '#d3cabd')
    ],
    elements: [
        rect(0, 0, 1080, 1080, 'bg'),
        // 顶部细线网格
        ...[180, 360, 540, 720, 900].map((x): El => vline(x, 30, 960, 'line', 1, { opacity: 0.45 })),
        ...[180, 360, 540, 720, 900].map((y): El => line(30, y, 1020, 'line', 1, { opacity: 0.45 })),

        // 半圆
        circle(70, 70, 440, 'accent'),
        rect(60, 290, 460, 300, 'bg'),
        // 蓝色方形与内圆
        rect(560, 70, 220, 220, 'accent2'),
        circle(620, 130, 100, 'bg'),
        ring(670, 180, 54, 'accent', 10),
        // 黄色三角
        triangle(820, 70, 190, 430, '#e2b33c', 50),
        triangle(862, 130, 106, 250, 'bg', 50, { opacity: 0.92 }),
        // 条纹块
        ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i): El => rect(560 + i * 32, 340, 18, 44, 'ink')),
        // 大圆环
        ring(620, 650, 150, 'accent', 34),
        circle(620, 650, 96, 'accent2'),
        rect(620 - 18, 650 - 94, 36, 188, 'bg'),
        rect(620 - 94, 650 - 18, 188, 36, 'bg'),
        // 墨色方块
        rect(70, 530, 280, 280, 'ink'),
        ring(210, 670, 74, 'accent2', 14),
        diamond(210, 670, 58, 'accent'),
        // 右下蓝色方块 + 小圆
        rect(850, 540, 170, 170, 'accent2'),
        circle(900, 590, 70, 'accent'),
        circle(990, 662, 26, 'ink'),
        circle(1002, 560, 16, 'accent2'),
        star(860, 748, 70, 'accent', 8, 45),
        // 点阵
        ...dotMatrix(390, 558, 4, 4, 30, 30, 'ink', (c, r) => 5 + ((c + r) % 3) * 3),
        // 标题与注解
        text(70, 350, 470, 86, 'BAUHAUS', 78, 'ink', { fontFamily: DISPLAY, fontWeight: 700, letterSpacing: 2 }),
        text(70, 442, 460, 32, 'GEOMETRY · COLOR · ORDER', 20, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        text(70, 846, 580, 118, '少即是多', 100, 'ink', { fontWeight: 900 }),
        text(70, 966, 580, 44, '形式追随功能 · 1919—2026', 30, 'muted', { letterSpacing: 2 }),
        text(700, 840, 290, 42, '01 / 几何构成', 26, 'ink', { fontWeight: 700 }),
        line(700, 892, 290, 'ink', 2),
        text(700, 906, 290, 84, '圆 · 方 · 三角\n三原色的理性游戏', 23, 'muted', { lineHeight: 1.55 }),
        rect(0, 1020, 1080, 60, 'ink'),
        text(70, 1036, 940, 38, 'GEOMETRIC COMPOSITION · 几何构成宣言', 23, 'bg', { letterSpacing: 5, fontFamily: GROTESK }),
        ...cornerMarks(26, 26, 1028, 1028, 22, 'ink', 2)
    ]
};

/* ========================================================================
 * V16 装饰艺术 · 黑金封面（3:4 · 1242×1660）
 * ===================================================================== */
const deco: VectorTemplate = {
    id: 'v-social-deco', no: 'V16', name: '装饰艺术 · 黑金封面', en: 'Art Deco Gala',
    desc: '对称扇形放射线、阶梯式鎏金边框与衬线大字，黑金配色营造复古奢华的晚宴邀请氛围。',
    tags: ['装饰艺术', '黑金', '奢华', '3:4'],
    group: 'social', w: 1242, h: 1660,
    palettes: [
        pal('noir', '黑金爵士', '#12110e', '#1c1a15', '#c9a45c', '#e8d6a2', '#f4eddd', '#928a79', '#33302a'),
        pal('emerald', '祖母绿', '#0e1a17', '#162722', '#d4b06a', '#f0dfb4', '#f2ece0', '#93a39c', '#263b34'),
        pal('wine', '酒红鎏金', '#1d0d12', '#2a1319', '#d9a65b', '#f2d9a8', '#f7ede4', '#a89092', '#3d2229')
    ],
    elements: [
        rect(0, 0, 1242, 1660, 'bg'),
        ...dotMatrix(100, 1600, 22, 3, 48, 14, 'line', 3, { opacity: 0.55 }),
        // 双层边框
        rect(44, 44, 1154, 1572, 'none', { stroke: 'accent', strokeWidth: 3 }),
        rect(68, 68, 1106, 1524, 'none', { stroke: 'accent2', strokeWidth: 1.2, opacity: 0.8 }),
        // 四角阶梯装饰
        ...[
            [44, 44, 1, 1], [1198, 44, -1, 1], [44, 1616, 1, -1], [1198, 1616, -1, -1]
        ].flatMap(([x, y, sx, sy]): El[] => {
            const px = (v: number): number => (sx > 0 ? x : x - v);
            const py = (v: number): number => (sy > 0 ? y : y - v);
            return [
                rect(Math.min(px(0), px(150)), Math.min(py(0), py(10)), 150, 10, 'accent2'),
                rect(Math.min(px(0), px(10)), Math.min(py(0), py(150)), 10, 150, 'accent2'),
                rect(Math.min(px(0), px(34)), Math.min(py(34), py(44)), 64, 6, 'accent'),
                rect(Math.min(px(34), px(40)), Math.min(py(34), py(34 + 64)), 6, 64, 'accent'),
                diamond(x + sx * 78, y + sy * 78, 14, 'accent2')
            ];
        }),

        // 顶部徽记与标题
        star(621 - 30, 92, 60, 'accent2', 8, 52),
        line(290, 122, 240, 'accent', 1.5, { opacity: 0.7 }),
        line(712, 122, 240, 'accent', 1.5, { opacity: 0.7 }),
        diamond(621, 122, 12, 'accent'),
        text(321, 160, 600, 36, '私 人 臻 享 · 年 度 盛 典', 26, 'accent2', { align: 'center', letterSpacing: 6 }),
        text(121, 206, 1000, 138, '鎏金时代', 108, 'ink', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 6 }),
        text(121, 342, 1000, 44, 'THE GILDED AGE', 28, 'accent2', { align: 'center', letterSpacing: 14, fontFamily: PLAYFAIR }),

        // 扇形主视觉
        ring(621, 820, 390, 'accent2', 2.2),
        ring(621, 820, 340, 'accent', 1.5),
        ring(621, 820, 290, 'accent2', 1.8),
        ring(621, 820, 240, 'accent', 1.5),
        ring(621, 820, 185, 'accent2', 3),
        ...rays(621, 820, 70, 390, 37, 'accent', 2, { opacity: 0.62 }, -180, 0),
        ...orbit(621, 820, 315, 40, 7, 7, 'accent2', { opacity: 0.8 }, -90, 0).filter(e => e.y + e.h <= 820),
        circle(621 - 95, 725, 190, 'accent2', { opacity: 0.92 }),
        rect(80, 820, 1082, 440, 'bg'),
        // 扇形中轴与阶梯
        rect(616, 640, 10, 360, 'bg'),
        rect(596, 700, 50, 10, 'bg'),
        rect(601, 760, 40, 10, 'bg'),
        diamond(621, 826, 24, 'accent2'),
        ...perforation(621, 852, 360, 22, 5, 'accent', true, { opacity: 0.6 }),
        ...perforation(180, 880, 880, 24, 4, 'accent2', false, { opacity: 0.35 }),
        text(130, 868, 360, 32, 'MMXXVI · 冬', 20, 'muted', { letterSpacing: 4 }),
        text(752, 868, 360, 32, 'NO. 08 · 邀请函', 20, 'muted', { align: 'right', letterSpacing: 4 }),

        // 下部文案
        line(250, 1112, 260, 'accent', 1.5, { opacity: 0.75 }),
        line(732, 1112, 260, 'accent', 1.5, { opacity: 0.75 }),
        diamond(621, 1112, 16, 'accent2'),
        text(221, 1140, 800, 92, '臻 品 鉴 赏', 70, 'accent2', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 10 }),
        text(171, 1244, 900, 54, '私享品鉴会 · 年度臻藏系列', 36, 'ink', { align: 'center', fontFamily: SERIF, letterSpacing: 4 }),
        line(391, 1318, 460, 'line', 1.5),
        text(271, 1344, 700, 46, '2026 年 12 月 20 日 · 19:30', 30, 'ink', { align: 'center', letterSpacing: 2 }),
        text(271, 1400, 700, 42, '城市艺术中心 · 三层宴会厅', 28, 'muted', { align: 'center', letterSpacing: 2 }),
        text(271, 1484, 700, 40, '诚 邀 出 席', 30, 'accent', { align: 'center', letterSpacing: 14, fontWeight: 700 }),
        text(271, 1540, 700, 34, 'RSVP · 仅限受邀嘉宾 · 请着正装出席', 22, 'muted', { align: 'center', letterSpacing: 3 })
    ]
};

/* ========================================================================
 * V17 复古未来 · 落日波浪（1:1 · 1080×1080）
 * ===================================================================== */
const sunset: VectorTemplate = {
    id: 'v-social-sunset', no: 'V17', name: '复古未来 · 落日波浪', en: 'Endless Sunset',
    desc: '条纹落日、远山剪影、点状海浪与粗体标题，七十年代复古未来主义的夏日海报。',
    tags: ['复古', '落日', '音乐节', '1:1'],
    group: 'social', w: 1080, h: 1080,
    palettes: [
        pal('dusk', '落日橙紫', '#2b1348', '#3a1a5e', '#ff7a3d', '#ffd166', '#fff1e0', '#b39ac9', '#4a2670'),
        pal('coast', '加州海岸', '#1b2a4a', '#243961', '#ff6b6b', '#ffd166', '#fff6e8', '#a9b8d4', '#33497a'),
        pal('matcha', '抹茶日落', '#1f2a1c', '#2a3824', '#f2a65a', '#e8e07a', '#f6f2e2', '#a3b193', '#384a30')
    ],
    elements: [
        rect(0, 0, 1080, 1080, 'bg'),
        // 星点
        ...dotMatrix(70, 44, 14, 2, 72, 34, 'ink', (c, r) => (c * 7 + r * 3) % 3 === 0 ? 3 : 4, { opacity: 0.55 }),
        ...[[240, 120, 2.4], [730, 88, 3], [900, 140, 2.2], [160, 190, 2]].flatMap(([x, y, pts]): El[] => [
            star(x, y, 18, 'accent2', pts, 42, { opacity: 0.85 })
        ]),
        // 标题
        text(100, 44, 880, 34, 'ENDLESS SUMMER · 2026', 22, 'accent2', { align: 'center', letterSpacing: 8, fontFamily: GROTESK }),
        text(120, 88, 840, 238, '落日\n海岸线', 104, 'ink', { align: 'center', fontWeight: 900, lineHeight: 1.08 }),
        // 落日与光环
        ring(540, 512, 208, 'accent2', 2, { opacity: 0.38 }),
        ring(540, 512, 232, 'accent2', 1.5, { opacity: 0.24, dash: 'dotted' }),
        circle(360, 332, 360, 'accent'),
        ...[
            [506, 8], [534, 11], [566, 15], [602, 20], [642, 26], [686, 34]
        ].map(([y, h]): El => rect(350, y, 380, h, 'bg')),
        line(360, 668, 360, 'accent2', 2, { opacity: 0.65 }),
        // 远山剪影
        triangle(0, 600, 290, 150, 'surface', 66),
        triangle(790, 606, 290, 144, 'surface', 38),
        triangle(250, 648, 190, 86, 'surface', 54),
        triangle(672, 652, 180, 80, 'surface', 44),
        rect(0, 726, 1080, 354, 'surface'),
        // 水面倒影与波浪
        ...[
            [752, 430], [790, 350], [836, 260], [892, 180], [950, 120]
        ].flatMap(([y, w], i): El[] => [rect(540 - w / 2, y, w, 8, 'accent2', { radius: 4, opacity: Math.max(0.22, 0.8 - i * 0.15) })]),
        ...dotWave(70, 1010, 812, 14, 4, 46, 5, 'accent2', { opacity: 0.72 }),
        ...dotWave(70, 1010, 856, 18, 3, 46, 5, 'ink', { opacity: 0.5 }),
        ...dotWave(70, 1010, 900, 12, 5, 46, 4, 'accent', { opacity: 0.75 }),
        ...dotWave(70, 1010, 944, 16, 4, 46, 4, 'accent2', { opacity: 0.45 }),
        // 底部信息
        text(70, 974, 940, 34, 'VOL. 07 · 2026.08.18 · 海岸线音乐节', 22, 'ink', { align: 'center', letterSpacing: 4, fontFamily: GROTESK, opacity: 0.85 }),
        rect(0, 1024, 1080, 56, 'ink'),
        text(70, 1038, 940, 34, '日落之后 · 夏夜派对', 26, 'bg', { align: 'center', letterSpacing: 8, fontWeight: 700 }),
        ...cornerMarks(26, 26, 1028, 1028, 24, 'accent2', 2).map(e => ({ ...e, opacity: 0.7 }))
    ]
};

/* ========================================================================
 * V18 杂志封面 · 编辑美学（3:4 · 1242×1660）
 * ===================================================================== */
const editorial: VectorTemplate = {
    id: 'v-social-editorial', no: 'V18', name: '杂志封面 · 编辑美学', en: 'Editorial Cover',
    desc: '巨幅刊头、抽象几何人像、分栏封面导读与条形码，像一本独立设计杂志的当季封面。',
    tags: ['杂志', '编辑设计', '封面', '3:4'],
    group: 'social', w: 1242, h: 1660,
    palettes: [
        pal('cream', '奶油杂志', '#efe7da', '#fbf7ee', '#c8543a', '#2c4a3b', '#1a1815', '#7b7468', '#d6cdbd'),
        pal('noir', '黑白锐刊', '#ececec', '#ffffff', '#e23b2e', '#151515', '#151515', '#6f6f6f', '#d0d0d0'),
        pal('bluetone', '蓝调特刊', '#dfe6ee', '#f6f9fc', '#e4572e', '#1f3a5f', '#101c2e', '#64748b', '#c5d2df')
    ],
    elements: [
        rect(0, 0, 1242, 1660, 'bg'),
        ...cornerMarks(36, 36, 1170, 1588, 24, 'ink', 2).map(e => ({ ...e, opacity: 0.55 })),
        text(60, 46, 500, 34, '独立出版 · 季刊', 21, 'muted', { letterSpacing: 5 }),
        text(700, 48, 482, 32, 'ISSUE 08 / 2026', 21, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(60, 88, 1122, 'ink', 2.5),
        // 刊头
        text(60, 96, 1122, 306, '特 辑', 248, 'ink', { align: 'center', fontFamily: SERIF, fontWeight: 700, letterSpacing: 24, lineHeight: 1.2 }),
        text(60, 404, 1122, 36, 'THE EDITORIAL · DESIGN & CULTURE', 24, 'muted', { align: 'center', letterSpacing: 10, fontFamily: GROTESK }),
        line(60, 452, 1122, 'ink', 2),

        // 抽象几何人像主视觉
        rect(940, 478, 180, 540, 'accent2'),
        rect(960, 502, 140, 492, 'none', { stroke: 'bg', strokeWidth: 1.5, opacity: 0.55 }),
        circle(560, 512, 460, 'accent', { opacity: 0.95 }),
        rect(640, 512, 300, 430, 'ink', { radius: 150 }),
        circle(696, 566, 230, 'surface'),
        ellipse(620, 792, 440, 280, 'surface'),
        rect(696, 566, 230, 230, 'surface', { radius: 0 }),
        circle(760, 640, 22, 'ink'),
        circle(860, 640, 22, 'ink'),
        ...arc(810, 700, 56, 120, 240, 'ink', 6),
        rect(810, 560, 8, 12, 'ink', { opacity: 0.6 }),
        // 装饰点阵与色条
        ...dotMatrix(1010, 520, 5, 8, 24, 24, 'surface', 5, { opacity: 0.75 }),
        rect(60, 470, 110, 8, 'accent'),
        vline(1124, 540, 360, 'ink', 1),
        ...perforation(1140, 552, 300, 22, 4, 'ink', true, { opacity: 0.6 }),
        text(1134, 546, 44, 420, '新\n锐\n设\n计\n现\n场', 26, 'ink', { align: 'center', lineHeight: 1.55, fontFamily: SERIF }),
        ...[0, 1, 2, 3, 4].map((i): El => rect(1020, 560 + i * 66, 34, 34, i % 2 === 0 ? 'surface' : 'accent', { radius: 2 })),

        // 左侧封面导读
        text(60, 506, 430, 180, '设计的\n第二种答案', 72, 'ink', { fontWeight: 700, lineHeight: 1.14 }),
        line(60, 700, 130, 'accent', 7),
        text(60, 730, 420, 96, '在喧闹的时代，\n重新理解克制、留白与秩序。', 28, 'muted', { lineHeight: 1.55 }),
        text(60, 866, 420, 32, '专题 / FEATURE', 22, 'accent2', { letterSpacing: 4, fontWeight: 700 }),
        text(60, 906, 420, 110, '从一张白纸开始\n的视觉实验', 42, 'ink', { fontWeight: 700, lineHeight: 1.3 }),
        text(60, 1040, 420, 80, '三位独立创作者，聊聊他们如何\n把日常素材变成有力量的画面。', 24, 'muted', { lineHeight: 1.5 }),

        // 底部栏目
        line(60, 1126, 1122, 'ink', 2),
        ...[
            ['01', '视觉笔记', '留白不是空，\n是给目光留出方向。'],
            ['02', '字体现场', '一款好字，\n就是一套隐形的网格。'],
            ['03', '色彩档案', '低饱和的层次，\n比高饱和更有余味。']
        ].flatMap(([no, title, desc], i): El[] => {
            const x = 60 + i * 390;
            return [
                text(x, 1152, 80, 44, no, 30, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x + 70, 1150, 260, 46, title, 32, 'ink', { fontWeight: 700 }),
                text(x, 1210, 340, 80, desc, 24, 'muted', { lineHeight: 1.5 })
            ];
        }),
        // 底部条码与价格
        line(60, 1322, 1122, 'line', 1.5),
        ...barcode(60, 1360, 210, 70, 'ink', 3),
        text(300, 1356, 280, 80, '¥ 38', 58, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
        text(300, 1432, 300, 30, '冬季刊 · 双月出版', 20, 'muted', { letterSpacing: 2 }),
        rect(700, 1346, 200, 86, 'accent'),
        text(700, 1368, 200, 42, '立即阅读', 30, '#ffffff', { align: 'center', fontWeight: 700, letterSpacing: 4 }),
        { type: 'qr', x: 950, y: 1340, w: 96, h: 96, qrText: QR_DEMO_URL, qrDark: 'ink' },
        text(1058, 1360, 130, 70, '扫码\n阅读本期', 20, 'muted', { lineHeight: 1.5 }),
        line(60, 1508, 1122, 'ink', 2),
        text(60, 1528, 700, 34, '独立出版 · 全部内容均为虚构示例', 20, 'muted', { letterSpacing: 2 }),
        text(880, 1528, 302, 34, 'P. 01 / 04', 20, 'muted', { align: 'right', fontFamily: GROTESK, letterSpacing: 3 })
    ]
};

/* ========================================================================
 * V19 酸性未来 · 液态网格（9:16 · 1080×1920）
 * ===================================================================== */
const acid: VectorTemplate = {
    id: 'v-social-acid', no: 'V19', name: '酸性未来 · 液态网格', en: 'Acid Future',
    desc: '荧光色大圆环、千鸟格条带与巨型展示字体，高饱和酸性美学，适合潮流活动与未来主题。',
    tags: ['酸性设计', '赛博', '潮流', '9:16'],
    group: 'social', w: 1080, h: 1920,
    palettes: [
        pal('lime', '酸绿黑', '#0a0a0a', '#131313', '#ccff00', '#f2f2f2', '#f5f5f0', '#8b8b85', '#262626'),
        pal('chrome', '铬蓝紫', '#0b0d1c', '#13162c', '#9f8cff', '#5ee7ff', '#f0f2ff', '#7f85a8', '#23294a'),
        pal('pink', '液态粉', '#120b12', '#1e131e', '#ff4fd8', '#ffe46b', '#fdeefb', '#a58ba3', '#332233')
    ],
    elements: [
        rect(0, 0, 1080, 1920, 'bg'),
        ...[45, 135, 225, 315, 405, 495, 585, 675, 765, 855, 945, 1035].map((x): El => vline(x, 0, 1920, 'line', 1, { opacity: 0.7 })),
        ...[90, 180, 270, 360, 450, 540, 630, 720, 810, 900, 990, 1080, 1170, 1260, 1350, 1440, 1530, 1620, 1710, 1800].map((y): El => line(0, y, 1080, 'line', 1, { opacity: 0.7 })),
        // 页眉
        text(50, 40, 600, 34, 'ACID / FUTURE', 24, 'ink', { letterSpacing: 8, fontFamily: GROTESK }),
        text(730, 42, 300, 32, 'EXPERIMENT 019', 20, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(50, 92, 980, 'ink', 2),

        // 主视觉圆环
        circle(360, 380, 360, 'accent', { opacity: 0.14 }),
        ring(540, 560, 400, 'accent', 3),
        ring(540, 560, 320, 'accent2', 2, { dash: 'dashed' }),
        ring(360, 760, 260, 'accent2', 2.5, { opacity: 0.72 }),
        ring(760, 700, 150, 'accent', 14, { opacity: 0.9 }),
        ...dotMatrix(760, 820, 5, 3, 26, 26, 'accent2', (c) => 6 + c * 2, { opacity: 0.85 }),
        // 标题
        text(50, 128, 980, 290, 'ACID', 250, 'accent', { align: 'center', fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.1 }),
        text(50, 392, 980, 150, '液态未来', 130, 'ink', { align: 'center', fontWeight: 900, letterSpacing: 8 }),
        text(50, 548, 980, 36, 'LET THE GRID MELT · 2026', 24, 'muted', { align: 'center', letterSpacing: 10, fontFamily: GROTESK }),

        // 中心徽章
        star(465, 684, 150, 'accent2', 12, 40),
        circle(505, 724, 70, 'bg'),
        text(505, 738, 70, 40, '26', 30, 'ink', { align: 'center', fontWeight: 700, fontFamily: GROTESK }),

        // 竖排标签
        text(56, 640, 40, 420, '未\n来\n实\n验\n室', 26, 'muted', { align: 'center', lineHeight: 1.7 }),
        text(984, 640, 40, 420, 'N\nE\nX\nT\n/\n2\n6', 22, 'muted', { align: 'center', lineHeight: 1.55, fontFamily: GROTESK }),

        // 千鸟格条带 + 文字
        ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].flatMap((i): El[] => [
            rect(60 + i * 40, 1048, 40, 40, i % 2 === 0 ? 'accent' : 'line'),
            rect(60 + i * 40, 1088, 40, 40, i % 2 === 0 ? 'line' : 'accent')
        ]),
        text(580, 1042, 450, 84, 'LIQUID\nGRID', 72, 'accent', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.04 }),
        text(580, 1224, 450, 100, '当网格开始融化，\n规则就有了新的形状。', 24, 'muted', { lineHeight: 1.55 }),

        // 撞色跑马灯
        rect(0, 1350, 1080, 72, 'accent'),
        text(0, 1366, 1080, 42, 'NEXT — NEXT — NEXT — NEXT — NEXT', 28, 'bg', { align: 'center', letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        line(0, 1436, 1080, 'accent2', 2),

        // 三张信息卡
        ...[
            ['01', '液态图形', '圆环与网格叠加，\n制造失重般的流动感。'],
            ['02', '酸性配色', '高饱和荧光色，\n在暗底上更有冲击力。'],
            ['03', '未来排版', '超大字与微缩注释，\n形成强烈尺度对比。']
        ].flatMap(([no, title, desc], i): El[] => {
            const x = 60 + i * 330;
            return [
                rect(x, 1470, 300, 190, 'surface', { radius: 16, stroke: 'line', strokeWidth: 1.5 }),
                text(x + 24, 1490, 80, 46, no, 32, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x + 24, 1546, 250, 44, title, 32, 'ink', { fontWeight: 700 }),
                text(x + 24, 1596, 260, 58, desc, 20, 'muted', { lineHeight: 1.5 })
            ];
        }),

        // 底部扫码与条形码
        ...barcode(60, 1702, 210, 64, 'ink', 5),
        text(300, 1706, 480, 36, '1080 × 1920 / RGB', 20, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        text(300, 1746, 480, 34, 'DESIGNED IN THE FUTURE', 20, 'ink', { letterSpacing: 4, fontFamily: GROTESK }),
        line(60, 1802, 700, 'line', 1.5),
        text(60, 1820, 680, 66, '无品牌 · 可自由编辑 · 原生矢量\n所有文字与图形均可单独修改', 22, 'muted', { lineHeight: 1.5 }),
        rect(850, 1648, 180, 180, 'surface', { radius: 12, stroke: 'accent', strokeWidth: 1.5 }),
        { type: 'qr', x: 866, y: 1664, w: 148, h: 148, qrText: QR_DEMO_URL, qrDark: 'ink' },
        text(840, 1840, 200, 32, 'SCAN / 进入未来', 18, 'muted', { align: 'center', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

export const SOCIAL_TEMPLATES: VectorTemplate[] = [
    shanshui, swiss, bauhaus, deco, sunset, editorial, acid
];
