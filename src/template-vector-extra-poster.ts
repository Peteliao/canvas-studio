/* 成品海报（多比例 · 原生矢量）—— 4:5 / 2:3 / 3:4 / A4 / 1:1
 * 与 9:16 成品海报分栏展示：全部用画布原生图元（色块 / 圆形 / 线条 / 文本 / 二维码）搭建，
 * 导入后每行文字、每个色块都能单独修改，切换配色即可整张换肤。 */
import { QR_DEMO_URL } from './qr-core';
import type { VectorTemplate } from './template-core';
import type { El } from './template-vector-kit';
import {
    DISPLAY, GROTESK, SERIF,
    circle, dotMatrix, dotWave, ellipse, line, pal, rays, rect,
    ring, segment, star, text, vline
} from './template-vector-kit';

/* ========================================================================
 * V37 晨雾 · 香氛新品（4:5 · 1080×1350）
 * ===================================================================== */
const aura: VectorTemplate = {
    id: 'v-poster-aura', no: 'V37', name: '晨雾 · 香氛新品', en: 'Morning Mist Launch',
    desc: '左文右图的香水新品海报：衬线大字「晨雾」配深色展台、玻璃瓶矢量插画与陶土色首发日期带，克制高级，适合新品发布与品牌主视觉。',
    tags: ['新品发布', '香氛', '高级', '4:5'],
    group: 'poster-plus', w: 1080, h: 1350,
    palettes: [
        pal('ivory', '晨雾白檀', '#f4efe6', '#fbf8f2', '#c95b36', '#1d2a3a', '#1b1c1f', '#7c766b', '#dcd4c6'),
        pal('noir', '午夜黑金', '#101114', '#17181c', '#b0863f', '#ece5d6', '#f3efe6', '#8e8a80', '#2c2f37'),
        pal('sage', '雾绿晨光', '#eef0e8', '#f8f9f4', '#4f7a5c', '#22382e', '#1b211d', '#6f7a70', '#d5dccf'),
        pal('rose', '玫瑰米金', '#f6ece6', '#fdf7f2', '#c2705f', '#3a2230', '#221a1d', '#85706c', '#e3d2c8')
    ],
    elements: [
        rect(0, 0, 1080, 1350, 'bg'),
        // 右侧深色展台
        rect(600, 0, 480, 1350, 'accent2'),

        // 展台顶部编号
        text(636, 54, 200, 44, 'N° 07', 34, 'accent', { fontFamily: GROTESK, fontWeight: 700, letterSpacing: 4 }),
        text(800, 62, 244, 34, 'EAU DE PARFUM', 18, 'bg', { align: 'right', letterSpacing: 3, fontFamily: GROTESK, opacity: 0.78 }),

        // 光环与玻璃瓶插画
        ring(840, 470, 232, 'accent', 2.5, { opacity: 0.92 }),
        ring(840, 470, 204, 'accent', 1.2, { opacity: 0.42, dash: 'dotted' }),
        ellipse(756, 664, 168, 20, 'accent', { opacity: 0.32 }),
        rect(798, 368, 84, 34, 'bg', { radius: 10 }),
        rect(802, 286, 76, 76, 'accent', { radius: 10 }),
        rect(812, 296, 10, 52, 'bg', { radius: 5, opacity: 0.32 }),
        rect(796, 356, 88, 14, 'accent', { radius: 4 }),
        rect(752, 392, 176, 270, 'bg', { radius: 26 }),
        rect(770, 410, 10, 94, 'line', { radius: 5, opacity: 0.65 }),
        rect(772, 552, 136, 72, 'accent', { radius: 4 }),
        text(772, 562, 136, 34, 'AURA', 26, 'bg', { align: 'center', fontFamily: GROTESK, fontWeight: 700, letterSpacing: 3 }),
        text(772, 596, 136, 24, 'N° 07', 17, 'bg', { align: 'center', fontFamily: GROTESK, letterSpacing: 2, opacity: 0.9 }),

        // 展台文案
        text(636, 728, 420, 30, 'AURORA ATELIER · 香氛实验室', 18, 'bg', { letterSpacing: 4, opacity: 0.72, fontFamily: GROTESK }),
        text(636, 786, 420, 136, '清晨五点的雾气，\n落在皮肤上，\n像一层温柔的白。', 26, 'bg', { lineHeight: 1.65, opacity: 0.88 }),
        text(636, 954, 420, 34, '佛手柑 · 白茶 · 雪松', 22, 'accent', { letterSpacing: 2 }),
        line(636, 1004, 400, 'bg', 1, { opacity: 0.28 }),
        text(636, 1020, 420, 28, 'TOP · HEART · BASE', 16, 'bg', { letterSpacing: 5, opacity: 0.6, fontFamily: GROTESK }),

        // 首发日期带
        rect(600, 1110, 480, 240, 'accent'),
        text(640, 1130, 410, 150, '10.01', 112, 'bg', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.05 }),
        text(640, 1278, 400, 34, 'GLOBAL LAUNCH · 全球首发', 20, 'accent2', { fontFamily: GROTESK, fontWeight: 700, letterSpacing: 3 }),
        text(860, 1278, 180, 32, '限量 500 瓶', 20, 'accent2', { align: 'right', letterSpacing: 1 }),

        // 左侧排版
        text(70, 58, 320, 36, 'AURORA ATELIER', 22, 'ink', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(360, 60, 200, 34, '2026 / 秋', 20, 'muted', { align: 'right', letterSpacing: 3 }),
        line(70, 106, 490, 'ink', 2),
        text(58, 146, 500, 240, '晨雾', 196, 'ink', { fontFamily: SERIF, fontWeight: 700, letterSpacing: 8, lineHeight: 1.12 }),
        text(70, 392, 490, 46, 'MORNING MIST', 34, 'accent', { fontFamily: GROTESK, fontWeight: 700, letterSpacing: 10 }),
        text(70, 448, 490, 34, 'EAU DE PARFUM · 淡香精 50ML', 20, 'muted', { letterSpacing: 3 }),
        rect(70, 522, 96, 8, 'accent'),
        text(70, 560, 490, 100, '把清晨的第一缕雾，\n装进一只透明的瓶子。', 32, 'ink', { lineHeight: 1.5 }),
        text(70, 692, 490, 84, '前调是刚剥开的佛手柑，中调是\n微凉的白茶，尾调落在雪松木上。', 24, 'muted', { lineHeight: 1.6 }),

        // 价格
        text(66, 826, 320, 104, '¥ 680', 78, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
        text(70, 932, 320, 30, '50 ML · 建议零售价', 20, 'muted', { letterSpacing: 2 }),

        // 二维码与页脚
        rect(70, 1010, 180, 180, '#ffffff', { radius: 16, stroke: 'line', strokeWidth: 1.5 }),
        { type: 'qr', x: 88, y: 1028, w: 144, h: 144, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(282, 1022, 290, 44, '扫码预约试香', 30, 'ink', { fontWeight: 700 }),
        text(282, 1076, 290, 74, '10 月 1 日全球首发\n限量 500 瓶 · 先到先得', 22, 'muted', { lineHeight: 1.55 }),
        text(282, 1162, 290, 28, 'AURORA ATELIER © 2026', 16, 'muted', { letterSpacing: 2, fontFamily: GROTESK }),
        line(70, 1240, 490, 'line', 1.5),
        text(70, 1256, 300, 30, 'P. 01 / 14', 18, 'muted', { fontFamily: GROTESK, letterSpacing: 3 }),
        text(360, 1256, 200, 30, '晨雾系列', 18, 'muted', { align: 'right', letterSpacing: 2 })
    ]
};

/* ========================================================================
 * V38 声浪 · 城市音乐节（2:3 · 1200×1800）
 * ===================================================================== */
const echoWave: VectorTemplate = {
    id: 'v-poster-echowave', no: 'V38', name: '声浪 · 城市音乐节', en: 'Echo Wave Festival',
    desc: '暗夜底色配荧光大字 ECHO / WAVE，跑马灯色带、双栏阵容表与巨型日期，声音波纹贯穿其中，适合演出、市集与潮流活动。',
    tags: ['音乐节', '演出', '暗夜荧光', '2:3'],
    group: 'poster-plus', w: 1200, h: 1800,
    palettes: [
        pal('lime', '声浪荧光', '#0b0b0e', '#15151a', '#d6ff3f', '#ff3d7f', '#f5f4ec', '#8b8b85', '#26262b'),
        pal('cyan', '深海电音', '#06101c', '#0d1a2b', '#38e8ff', '#ff7a45', '#eaf6ff', '#7f97ad', '#17304a'),
        pal('violet', '紫夜脉冲', '#0e0a1a', '#181228', '#b28cff', '#ffd166', '#f3efff', '#8d84a8', '#2a2142'),
        pal('ember', '熔岩橙黑', '#120b08', '#1d120c', '#ff7a2f', '#ffd23f', '#fdf1e3', '#9b8474', '#33211a')
    ],
    elements: [
        rect(0, 0, 1200, 1800, 'bg'),
        // 页眉
        text(70, 54, 620, 38, 'ECHO WAVE FESTIVAL', 24, 'ink', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(820, 58, 310, 34, 'VOL.04 / 2026', 20, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(70, 104, 1060, 'ink', 2),

        // 主标题
        text(62, 122, 900, 290, 'ECHO', 256, 'ink', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.05 }),
        text(62, 394, 930, 290, 'WAVE', 256, 'accent', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.05 }),
        circle(1010, 160, 146, 'accent2'),
        text(1010, 198, 146, 64, '26', 54, 'bg', { align: 'center', fontFamily: DISPLAY, fontWeight: 700 }),
        text(70, 712, 760, 40, '城市声浪 · 夏日电子音乐节', 28, 'ink', { letterSpacing: 6 }),

        // 声波点线
        ...dotWave(70, 1130, 762, 12, 5, 62, 5, 'accent2', { opacity: 0.75 }),

        // 跑马灯色带
        rect(0, 784, 1200, 66, 'accent'),
        text(0, 800, 1200, 42, 'TECHNO — HOUSE — LIVE — ART — TECHNO — HOUSE — LIVE — ART', 26, 'bg', { align: 'center', letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),

        // 演出阵容
        text(70, 886, 480, 30, 'LINEUP / 演出阵容', 22, 'accent2', { letterSpacing: 5, fontFamily: GROTESK, fontWeight: 700 }),
        ...[
            ['01', 'NOVA KID', 'LIVE SET'],
            ['02', 'LUMEN', 'TECHNO'],
            ['03', '陈默 CHEN MO', 'HOUSE'],
            ['04', 'PIXEL RAIN', 'HYBRID'],
            ['05', 'KAIJU', 'BASS'],
            ['06', '午夜电台', 'CLOSING']
        ].flatMap(([no, name, role], i): El[] => {
            const x = i % 2 === 0 ? 70 : 630;
            const y = 934 + Math.floor(i / 2) * 72;
            return [
                text(x, y + 10, 50, 30, no, 22, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x + 56, y, 280, 50, name, 38, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x + 336, y + 12, 164, 28, role, 20, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),
                line(x, y + 58, 500, 'line', 1.5)
            ];
        }),

        // 日期与地点
        line(70, 1160, 1060, 'ink', 2),
        text(62, 1174, 1060, 150, '06.20 — 06.21', 112, 'ink', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.05 }),
        text(70, 1322, 620, 34, 'SAT — SUN · 14:00 — 23:00', 22, 'muted', { letterSpacing: 5, fontFamily: GROTESK }),
        text(700, 1318, 430, 40, '滨江公园 · 3 号舞台', 24, 'ink', { align: 'right', letterSpacing: 2 }),

        // 票价与二维码
        text(70, 1392, 420, 30, 'EARLY BIRD / 早鸟票', 22, 'accent2', { letterSpacing: 5, fontFamily: GROTESK, fontWeight: 700 }),
        text(66, 1424, 340, 112, '¥ 199', 86, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
        text(70, 1540, 480, 34, '现场 ¥ 259 · 双日通票 ¥ 359', 22, 'muted', { letterSpacing: 1 }),
        ...dotWave(560, 830, 1478, 24, 2, 18, 6, 'accent', { opacity: 0.85 }),
        ...dotWave(560, 830, 1528, 16, 3, 18, 5, 'accent2', { opacity: 0.8 }),
        rect(880, 1380, 250, 250, '#ffffff', { radius: 18 }),
        { type: 'qr', x: 898, y: 1398, w: 214, h: 214, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(880, 1642, 250, 30, '扫码购票 · SCAN TO JOIN', 18, 'ink', { align: 'center', letterSpacing: 2, fontFamily: GROTESK }),

        // 页脚
        line(70, 1706, 1060, 'line', 1.5),
        text(70, 1722, 760, 30, 'ECHO WAVE FESTIVAL 2026 · 全部信息为虚构示例', 18, 'muted', { letterSpacing: 2 }),
        text(870, 1722, 260, 30, 'P. 02 / 14', 18, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V39 慢萃 · 精品咖啡风味卡（3:4 · 1200×1600）
 * ===================================================================== */
const slowBrew: VectorTemplate = {
    id: 'v-poster-slowbrew', no: 'V39', name: '慢萃 · 咖啡风味卡', en: 'Slow Brew Notes',
    desc: '俯视拉花杯的矢量插画占满上半版，下半版是衬线大字、产地 / 处理法 / 风味三栏与点单二维码，暖调纸感，适合咖啡馆与饮品上新。',
    tags: ['咖啡', '餐饮', '暖调', '3:4'],
    group: 'poster-plus', w: 1200, h: 1600,
    palettes: [
        pal('cream', '奶油榛果', '#f1e7d7', '#fbf6ec', '#b06a32', '#8a3f2a', '#2e2118', '#85725f', '#ddcdb8'),
        pal('matcha', '抹茶拿铁', '#e8ead9', '#f7f8ee', '#6f8f4e', '#b4692f', '#22301f', '#6f7a63', '#cfd6bd'),
        pal('midnight', '夜咖黑金', '#151210', '#1f1a16', '#d9a45b', '#f0d9a8', '#f5ecdd', '#9c8e7d', '#322a23'),
        pal('berry', '莓果美式', '#f3e3e0', '#fdf4f1', '#a8453f', '#6d3a4d', '#2b1a1a', '#8a6f6b', '#e0c9c4')
    ],
    elements: [
        rect(0, 0, 1200, 1600, 'bg'),
        // 页眉
        text(80, 56, 640, 38, 'SLOW BREW ROASTERY', 22, 'ink', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(760, 60, 360, 34, 'SINGLE ORIGIN · NO.12', 20, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(80, 106, 1040, 'ink', 2),

        // 俯视咖啡杯插画
        circle(280, 190, 640, 'surface'),
        ring(600, 510, 320, 'line', 2),
        ring(600, 510, 292, 'line', 1.2, { opacity: 0.85, dash: 'dotted' }),
        ring(868, 510, 86, 'ink', 30),
        circle(400, 310, 400, 'ink'),
        circle(428, 338, 344, 'surface'),
        circle(446, 356, 308, 'accent'),
        ring(600, 510, 112, 'accent2', 9, { opacity: 0.82 }),
        ring(600, 510, 72, 'accent2', 7, { opacity: 0.66 }),
        circle(586, 496, 28, 'accent2', { opacity: 0.82 }),
        // 杯旁竖排小字
        text(84, 300, 44, 220, '水\n洗\nG\n1', 24, 'muted', { align: 'center', lineHeight: 1.6 }),
        text(1092, 300, 44, 280, '埃\n塞\n俄\n比\n亚', 24, 'muted', { align: 'center', lineHeight: 1.6 }),

        // 标题
        text(66, 868, 480, 230, '慢萃', 180, 'ink', { fontFamily: SERIF, fontWeight: 700, letterSpacing: 10, lineHeight: 1.12 }),
        text(516, 886, 600, 210, 'SLOW\nBREW', 92, 'accent', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.05 }),
        text(520, 1100, 600, 34, 'SLOW BREW · 手冲咖啡专门店', 22, 'muted', { letterSpacing: 3, fontFamily: GROTESK }),

        // 三栏信息
        line(80, 1170, 1040, 'ink', 2),
        vline(410, 1200, 132, 'line', 1.5),
        vline(780, 1200, 132, 'line', 1.5),
        text(80, 1196, 300, 28, '产地 / ORIGIN', 18, 'accent2', { letterSpacing: 3, fontFamily: GROTESK, fontWeight: 700 }),
        text(80, 1232, 300, 92, '埃塞俄比亚\n耶加雪菲', 30, 'ink', { lineHeight: 1.45 }),
        text(450, 1196, 300, 28, '处理法 / PROCESS', 18, 'accent2', { letterSpacing: 3, fontFamily: GROTESK, fontWeight: 700 }),
        text(450, 1232, 300, 92, '水洗 G1 · 浅中烘\n明亮柑橘酸质', 30, 'ink', { lineHeight: 1.45 }),
        text(820, 1196, 300, 28, '风味 / NOTES', 18, 'accent2', { letterSpacing: 3, fontFamily: GROTESK, fontWeight: 700 }),
        text(820, 1232, 300, 92, '茉莉 · 蜂蜜\n红茶尾韵', 30, 'ink', { lineHeight: 1.45 }),

        // 价格与点单
        text(66, 1362, 300, 116, '¥ 38', 88, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
        text(80, 1484, 320, 30, '中杯 · 手冲 / 冰滴 +6', 20, 'muted', { letterSpacing: 1 }),
        text(430, 1388, 420, 96, '每日 08:00 — 20:00\n建国西路 218 号', 26, 'ink', { lineHeight: 1.6 }),
        rect(900, 1330, 220, 220, '#ffffff', { radius: 18, stroke: 'line', strokeWidth: 1.5 }),
        { type: 'qr', x: 918, y: 1348, w: 184, h: 184, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(880, 1560, 260, 30, '扫码点单 · 免排队', 20, 'muted', { align: 'center', letterSpacing: 2 }),

        // 页脚
        line(80, 1558, 760, 'line', 1.5),
        text(80, 1568, 700, 28, 'SLOW BREW ROASTERY · 每日烘焙 · 全部信息为虚构示例', 18, 'muted', { letterSpacing: 2 })
    ]
};

/* ========================================================================
 * V40 字体的秩序 · 设计讲座（A4 · 1240×1754）
 * ===================================================================== */
const typeTalk: VectorTemplate = {
    id: 'v-poster-typetalk', no: 'V40', name: '字体的秩序 · 设计讲座', en: 'Type & Order Lecture',
    desc: '瑞士网格风格的讲座海报：超粗中文标题压阵，右侧通栏色带承载期号、竖排系列名与预约二维码，主讲 / 时间 / 地点信息一屏读全。',
    tags: ['讲座', '瑞士风格', '字体', 'A4'],
    group: 'poster-plus', w: 1240, h: 1754,
    palettes: [
        pal('paper', '纸白朱红', '#f1eee6', '#ffffff', '#e0392b', '#1c1c1c', '#161616', '#6e6a61', '#d8d3c6'),
        pal('blue', '蓝白秩序', '#eef1f6', '#ffffff', '#1f4fd8', '#0f1c3f', '#101827', '#67718a', '#d3d9e6'),
        pal('night', '夜黑荧光', '#121212', '#1c1c1c', '#d8ff3e', '#f5f2ea', '#f4f1e8', '#8f8d86', '#2b2b2b'),
        pal('kraft', '牛皮纸黑', '#e7dac5', '#f6eddd', '#b23a2a', '#1e1b18', '#1b1815', '#776b5c', '#d2c2a8')
    ],
    elements: [
        rect(0, 0, 1240, 1754, 'bg'),
        // 右侧通栏色带
        rect(900, 0, 340, 1754, 'accent'),
        text(930, 40, 280, 170, '04', 150, 'bg', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.05 }),
        text(930, 222, 280, 30, 'LECTURE SERIES', 18, 'bg', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700, opacity: 0.92 }),
        text(1030, 300, 80, 480, '设\n计\n讲\n座\n系\n列', 40, 'bg', { align: 'center', lineHeight: 1.85, fontFamily: SERIF, fontWeight: 700 }),
        ring(1070, 880, 110, 'bg', 3, { opacity: 0.92 }),
        ring(1070, 880, 132, 'bg', 1.5, { opacity: 0.5, dash: 'dotted' }),
        star(1020, 830, 100, 'bg', 12, 40),
        text(930, 380, 30, 500, 'T\nY\nP\nE\n&\nO\nR\nD\nE\nR', 20, 'bg', { align: 'center', lineHeight: 1.55, fontFamily: GROTESK, opacity: 0.85 }),
        rect(930, 1320, 280, 280, '#ffffff', { radius: 20 }),
        { type: 'qr', x: 954, y: 1344, w: 232, h: 232, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(930, 1614, 280, 34, '扫码预约座位', 24, 'bg', { align: 'center', letterSpacing: 4 }),
        text(930, 1680, 280, 30, 'FREE ADMISSION', 18, 'bg', { align: 'center', letterSpacing: 5, fontFamily: GROTESK, fontWeight: 700, opacity: 0.9 }),

        // 左侧内容
        text(80, 64, 500, 36, '设计讲座 · 2026 春季', 22, 'ink', { letterSpacing: 5 }),
        text(560, 68, 300, 32, 'NO. 04 / 2026', 20, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(80, 110, 780, 'ink', 2),
        text(68, 138, 800, 250, '字体的', 228, 'ink', { fontWeight: 900, letterSpacing: 6, lineHeight: 1.08 }),
        text(68, 384, 480, 250, '秩序', 228, 'accent', { fontWeight: 900, letterSpacing: 6, lineHeight: 1.08 }),
        text(600, 470, 260, 120, 'TYPE &\nORDER', 50, 'ink', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.12 }),
        text(80, 656, 780, 40, 'TYPE & ORDER · 字体排印的十二栏秩序', 26, 'muted', { letterSpacing: 4 }),
        line(80, 720, 780, 'ink', 4),

        // 信息网格
        text(80, 750, 360, 28, '主讲 / SPEAKER', 18, 'accent', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        text(80, 784, 370, 56, '林知远', 40, 'ink', { fontWeight: 700 }),
        text(80, 846, 370, 30, '平面设计师 · 字体研究者', 22, 'muted' ),
        text(470, 750, 380, 28, '时间 / TIME', 18, 'accent', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        text(470, 786, 390, 50, '2026.04.18 周六', 34, 'ink', { fontWeight: 700 }),
        text(470, 846, 390, 30, '14:30 — 16:30 · 提前 15 分钟入场', 22, 'muted'),
        text(80, 902, 360, 28, '地点 / VENUE', 18, 'accent', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        text(80, 938, 390, 50, '美术学院 · 报告厅 A101', 32, 'ink', { fontWeight: 700 }),
        text(80, 996, 390, 30, '南区 3 号楼 · 一层东侧', 22, 'muted'),
        text(470, 902, 380, 28, '入场 / ADMISSION', 18, 'accent', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        text(470, 938, 390, 50, '免费入场 · 预约留座', 32, 'ink', { fontWeight: 700 }),
        text(470, 996, 390, 30, '限额 120 人 · 凭二维码签到', 22, 'muted'),

        // 导语与栏格装饰
        text(80, 1072, 760, 100, '从铅字到屏幕，网格始终是看不见的秩序。\n两小时，讲清楚字体、栏宽与留白之间的数学。', 28, 'muted', { lineHeight: 1.65 }),
        ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i): El => rect(80 + i * 65, 1210, 40, 12, i === 4 ? 'accent' : 'ink', { opacity: i === 4 ? 1 : 0.88 })),
        text(80, 1240, 780, 30, '12 COLUMNS · 8 PT BASELINE · 4.5 : 1 CONTRAST', 18, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),

        // 行动号召
        text(80, 1322, 780, 126, '带上你的笔记本，\n一起把版式拆开看。', 44, 'ink', { fontWeight: 700, lineHeight: 1.35 }),
        rect(80, 1478, 270, 76, 'ink'),
        text(80, 1500, 270, 42, '立即预约 →', 28, 'bg', { align: 'center', fontWeight: 700, letterSpacing: 3 }),
        text(380, 1488, 420, 70, '扫码或点击预约\n名额有限，先到先得', 22, 'muted', { lineHeight: 1.5 }),

        // 页脚
        line(80, 1680, 780, 'line', 1.5),
        text(80, 1696, 560, 30, 'SCHOOL OF DESIGN · 设计学院 主办', 18, 'muted', { letterSpacing: 3 }),
        text(560, 1696, 300, 30, 'P. 04 / 14', 18, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V41 夏日汽水 · 快闪市集（4:5 · 1080×1350）
 * ===================================================================== */
const soda: VectorTemplate = {
    id: 'v-poster-soda', no: 'V41', name: '夏日汽水 · 快闪市集', en: 'Summer Soda Market',
    desc: '柠檬太阳、汽水瓶矢量插画与珊瑚色超大字 SODA，明亮清爽的夏日市集海报，适合快闪店、市集、饮品促销与周末活动。',
    tags: ['市集', '夏日', '饮品', '4:5'],
    group: 'poster-plus', w: 1080, h: 1350,
    palettes: [
        pal('sky', '汽水蓝', '#d9f1ef', '#fffdf5', '#ff6b4a', '#ffd23f', '#0f3b44', '#4d7f85', '#a8d8d4'),
        pal('melon', '西瓜红', '#ffe6dd', '#fffaf4', '#e8453c', '#ffc53d', '#3a1613', '#9a6a5f', '#f0c4b6'),
        pal('grape', '葡萄汽水', '#e9e1ff', '#faf7ff', '#7a4fe0', '#ffd23f', '#22153f', '#6f6590', '#cfc2f0'),
        pal('soda', '抹茶苏打', '#e4f0d8', '#fbfdf4', '#e86a3a', '#ffd23f', '#1e3319', '#5f7a57', '#c3d9b2')
    ],
    elements: [
        rect(0, 0, 1080, 1350, 'bg'),
        // 柠檬太阳
        ...rays(540, 640, 244, 300, 24, 'accent2', 10),
        circle(310, 410, 460, 'accent2'),

        // 页眉
        text(64, 48, 540, 38, 'SUMMER SODA MARKET', 24, 'ink', { letterSpacing: 5, fontFamily: GROTESK, fontWeight: 700 }),
        text(660, 52, 356, 34, '2026.07.18 — 07.19', 22, 'ink', { align: 'right', letterSpacing: 2, fontFamily: GROTESK }),

        // 标题
        text(54, 92, 720, 200, '夏日汽水', 168, 'ink', { fontWeight: 900, letterSpacing: 6, lineHeight: 1.12 }),
        text(64, 306, 540, 46, '把夏天，装进瓶子里。', 32, 'ink', { letterSpacing: 4 }),

        // 汽水瓶插画
        segment(566, 470, 642, 308, 'accent', 18),
        rect(506, 424, 68, 84, 'surface', { stroke: 'ink', strokeWidth: 5 }),
        rect(450, 500, 180, 420, 'surface', { radius: 34, stroke: 'ink', strokeWidth: 5 }),
        circle(486, 556, 18, 'bg'),
        circle(560, 600, 24, 'bg'),
        circle(504, 668, 14, 'bg'),
        circle(590, 724, 12, 'bg'),
        rect(468, 520, 12, 136, 'bg', { radius: 6, opacity: 0.92 }),
        rect(450, 690, 180, 150, 'accent', { stroke: 'ink', strokeWidth: 5 }),
        text(450, 704, 180, 58, 'SODA', 44, '#ffffff', { align: 'center', fontFamily: DISPLAY, fontWeight: 700, letterSpacing: 2 }),
        text(450, 768, 180, 32, '汽水 · 07', 22, '#ffffff', { align: 'center', letterSpacing: 3 }),
        ...dotWave(468, 612, 820, 5, 3, 14, 4, '#ffffff', { opacity: 0.9 }),
        rect(498, 376, 84, 52, 'accent', { radius: 10, stroke: 'ink', strokeWidth: 5 }),

        // 巨型 SODA
        text(56, 934, 968, 250, 'SODA', 236, 'accent', { align: 'center', fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.02 }),

        // 底部信息
        line(56, 1190, 968, 'ink', 3),
        text(56, 1206, 540, 40, '07.18 — 07.19 · 12:00 — 21:00', 26, 'ink', { fontFamily: GROTESK, fontWeight: 700, letterSpacing: 2 }),
        text(56, 1256, 540, 34, '滨江草坪 · 12 个汽水摊位 · 免费入场', 22, 'muted', { letterSpacing: 1 }),
        text(600, 1206, 260, 40, '早鸟券 ¥5', 28, 'accent', { fontWeight: 700, letterSpacing: 2 }),
        text(600, 1256, 260, 34, '限量 2000 张', 20, 'muted'),
        rect(886, 1196, 128, 128, '#ffffff', { radius: 12, stroke: 'line', strokeWidth: 1.5 }),
        { type: 'qr', x: 898, y: 1208, w: 104, h: 104, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(866, 1322, 168, 24, '扫码领 5 元券', 16, 'muted', { align: 'center', letterSpacing: 1 })
    ]
};

/* ========================================================================
 * V42 加入我们 · 招聘海报（1:1 · 1080×1080）
 * ===================================================================== */
const joinUs: VectorTemplate = {
    id: 'v-poster-joinus', no: 'V42', name: '加入我们 · 招聘海报', en: 'Join The Team',
    desc: 'JOIN / US 巨型展示字配撞色色块，四个开放岗位一列排开，底部扫码投递简历，适合品牌与团队招募。',
    tags: ['招聘', '团队', '撞色', '1:1'],
    group: 'poster-plus', w: 1080, h: 1080,
    palettes: [
        pal('night', '深夜柠檬', '#111114', '#1a1a1f', '#f2e14c', '#ff6b4a', '#f4f1e8', '#8f8d86', '#2a2a30'),
        pal('paper', '白纸蓝墨', '#f2f0ea', '#ffffff', '#1f4fd8', '#ff6b4a', '#14161c', '#6f7280', '#d9d6cc'),
        pal('forest', '墨绿森林', '#0f231c', '#173128', '#ffd23f', '#ff8a5b', '#f1f6ef', '#8fa69a', '#24453a'),
        pal('signal', '信号红白', '#f6efe4', '#fffdf8', '#e0392b', '#151515', '#17161a', '#7b7468', '#ddd3c4')
    ],
    elements: [
        rect(0, 0, 1080, 1080, 'bg'),
        // 页眉
        text(60, 46, 560, 36, 'WE ARE HIRING · 2026', 24, 'ink', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(720, 50, 300, 32, 'NO. 05 / 06', 20, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(60, 92, 960, 'ink', 2),

        // 主标题
        text(52, 112, 680, 250, 'JOIN', 232, 'ink', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.02 }),
        text(52, 352, 420, 250, 'US', 232, 'accent', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.02 }),
        rect(740, 112, 280, 480, 'accent'),
        text(764, 158, 232, 270, '加入\n我们', 108, 'bg', { fontWeight: 900, lineHeight: 1.28 }),
        text(764, 498, 232, 30, 'JOIN THE TEAM', 18, 'bg', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        ...dotMatrix(764, 540, 6, 2, 20, 20, 'bg', 6),

        // 开放岗位
        text(60, 622, 420, 30, 'OPEN ROLES / 开放岗位', 22, 'accent2', { letterSpacing: 5, fontFamily: GROTESK, fontWeight: 700 }),
        ...[
            ['01', '视觉设计师', '品牌 / 平面'],
            ['02', '动效设计师', 'Motion / 3D'],
            ['03', '前端工程师', 'Web / Canvas'],
            ['04', '内容策划', 'Copy / Social']
        ].flatMap(([no, title, tag], i): El[] => {
            const x = 60 + i * 240;
            return [
                text(x, 668, 80, 30, no, 22, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x, 702, 220, 46, title, 30, 'ink', { fontWeight: 700 }),
                text(x, 752, 220, 30, tag, 20, 'muted'),
                ...(i > 0 ? [vline(x - 20, 668, 112, 'line', 1.5)] : [])
            ];
        }),

        // 投递方式
        line(60, 808, 960, 'ink', 2),
        rect(60, 836, 160, 160, '#ffffff', { radius: 14 }),
        { type: 'qr', x: 74, y: 850, w: 132, h: 132, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(250, 836, 420, 46, '扫码投递简历', 34, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(250, 892, 480, 80, 'join@canvas.studio\n简历截止 05.31 · 一周内回复', 22, 'muted', { lineHeight: 1.6 }),
        text(700, 836, 320, 50, '上海 · 深圳', 34, 'ink', { align: 'right', fontWeight: 700, letterSpacing: 2 }),
        text(700, 890, 320, 34, '全职 / 远程友好', 22, 'muted', { align: 'right', letterSpacing: 1 }),
        text(700, 938, 320, 34, '五险一金 · 弹性办公', 22, 'muted', { align: 'right' }),

        // 页脚
        line(60, 1020, 960, 'line', 1.5),
        text(60, 1032, 600, 28, 'CANVAS STUDIO · 设计驱动型团队', 18, 'muted', { letterSpacing: 3 }),
        text(760, 1032, 260, 28, 'P. 05 / 14', 18, 'muted', { align: 'right', fontFamily: GROTESK, letterSpacing: 3 })
    ]
};

export const POSTER_TEMPLATES: VectorTemplate[] = [
    aura, echoWave, slowBrew, typeTalk, soda, joinUs
];
