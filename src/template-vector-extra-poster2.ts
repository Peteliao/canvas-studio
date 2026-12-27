/* 成品海报（多比例 · 原生矢量）第二批 V43—V50
 * 与第一批同样由原生图元构成：文案分行清晰、单块文字可直接双击替换，配色一键换肤。 */
import { QR_DEMO_URL } from './qr-core';
import type { VectorTemplate } from './template-core';
import type { El } from './template-vector-kit';
import {
    DISPLAY, GROTESK, SERIF,
    circle, cornerMarks, dotMatrix, ellipse, line, pal,
    rect, ring, segment, star, text, triangle, vline
} from './template-vector-kit';

/* ========================================================================
 * V43 品牌宣言 · 长期主义（3:4 · 1200×1600）
 * ===================================================================== */
const manifesto: VectorTemplate = {
    id: 'v-poster-manifesto', no: 'V43', name: '品牌宣言 · 长期主义', en: 'Long-Term Manifesto',
    desc: '四字巨型黑体「长期主义」压阵，配竖排 LONG-TERMISM、三条原则与品牌落款，留白大气，适合品牌形象、企业文化与年度主张。',
    tags: ['品牌宣言', '极简', '大字', '3:4'],
    group: 'poster-plus', w: 1200, h: 1600,
    palettes: [
        pal('paper', '纸白朱红', '#f2efe8', '#ffffff', '#e0392b', '#1b1b1b', '#141414', '#6f6b62', '#d9d4c8'),
        pal('night', '夜黑鎏金', '#111214', '#1a1b1f', '#e2b33c', '#f5f2ea', '#f4f1e8', '#8e8b83', '#2a2b30'),
        pal('cobalt', '钴蓝秩序', '#eef1f6', '#ffffff', '#1f4fd8', '#0f1c3f', '#101827', '#66708a', '#d5dbe8'),
        pal('clay', '陶土米白', '#efe6da', '#faf5ec', '#b4552e', '#2f2a24', '#221d18', '#7d7264', '#dccfbd')
    ],
    elements: [
        rect(0, 0, 1200, 1600, 'bg'),
        // 页眉
        text(90, 56, 520, 36, 'MANIFESTO · 2026', 22, 'ink', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(760, 60, 350, 32, 'NO. 01 / 品牌宣言', 20, 'muted', { align: 'right', letterSpacing: 3 }),
        line(90, 112, 1020, 'ink', 2),

        // 巨型四字
        text(78, 148, 630, 630, '长期\n主义', 290, 'ink', { fontWeight: 900, letterSpacing: 8, lineHeight: 1.06 }),
        // 右侧编号与英文
        rect(752, 150, 120, 120, 'accent'),
        text(752, 180, 120, 60, '01', 48, 'bg', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        text(750, 318, 360, 290, 'LONG\nTERM\nISM', 88, 'accent', { fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.05 }),
        line(752, 640, 358, 'ink', 2),
        text(752, 660, 358, 92, '不追风口，\n只做时间的朋友。', 28, 'ink', { lineHeight: 1.55 }),

        // 主张
        line(90, 812, 1020, 'ink', 3),
        text(90, 840, 1020, 66, '把每一件小事，做到经得起时间。', 46, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(90, 920, 1020, 100, '真正有价值的事，都需要时间慢慢长出来：不急于一时的高声量，\n把每一处细节做扎实，让作品替我们说话。', 28, 'muted', { lineHeight: 1.65 }),

        // 三条原则
        ...[
            ['01', '专注', '一次只做好一件事，\n把力气花在刀刃上。'],
            ['02', '克制', '少即是多，慢即是快，\n留白也是内容。'],
            ['03', '复利', '每天进步一点点，\n时间会给出答案。']
        ].flatMap(([no, title, desc], i): El[] => {
            const x = 90 + i * 340;
            return [
                line(x, 1050, 300, 'ink', 2),
                text(x, 1068, 80, 30, no, 22, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x, 1104, 300, 52, title, 40, 'ink', { fontWeight: 700, letterSpacing: 2 }),
                text(x, 1168, 310, 62, desc, 24, 'muted', { lineHeight: 1.55 })
            ];
        }),

        // 二维码与落款
        rect(90, 1290, 140, 140, '#ffffff', { radius: 14, stroke: 'line', strokeWidth: 1.5 }),
        { type: 'qr', x: 102, y: 1302, w: 116, h: 116, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(262, 1294, 520, 42, '扫码，和我们聊聊你的长期计划', 28, 'ink', { fontWeight: 700 }),
        text(262, 1346, 520, 32, 'hello@longview.studio · 每周一回复', 20, 'muted', { letterSpacing: 1 }),
        text(760, 1294, 350, 36, 'LONGVIEW STUDIO', 24, 'ink', { align: 'right', fontFamily: GROTESK, fontWeight: 700, letterSpacing: 4 }),
        text(760, 1340, 350, 32, 'EST. 2016 · 上海', 20, 'muted', { align: 'right', letterSpacing: 2 }),

        // 页脚
        line(90, 1486, 1020, 'line', 1.5),
        text(90, 1502, 700, 30, 'LONGVIEW STUDIO · 品牌宣言 · 全部信息为虚构示例', 18, 'muted', { letterSpacing: 2 }),
        text(800, 1502, 310, 30, 'P. 07 / 14', 18, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V44 设计训练营 · 招生（4:5 · 1080×1350）
 * ===================================================================== */
const bootcamp: VectorTemplate = {
    id: 'v-poster-bootcamp', no: 'V44', name: '设计训练营 · 招生', en: 'Design Bootcamp',
    desc: '粗边框、撞色色块与「21 天」巨型数字，三张课程卡片 + 早鸟价色带 + 报名二维码，信息一目了然，适合课程招生与训练营。',
    tags: ['招生', '课程', '撞色', '4:5'],
    group: 'poster-plus', w: 1080, h: 1350,
    palettes: [
        pal('volt', '柠檬撞蓝', '#f4e33d', '#fffdf2', '#1f3fd8', '#121212', '#121212', '#5f5820', '#d9c82f'),
        pal('coral', '珊瑚米白', '#ffe6dc', '#fffaf5', '#e0392b', '#17161a', '#1a1613', '#8a6a60', '#f0c9bb'),
        pal('mint', '薄荷深绿', '#d6f2e4', '#f6fdf9', '#12805c', '#0f2b23', '#10231d', '#557a6c', '#b3dfcd'),
        pal('night', '暗夜荧光', '#141416', '#1f1f24', '#d8ff3e', '#f5f2ea', '#f4f1e8', '#8f8d86', '#2b2b31')
    ],
    elements: [
        rect(0, 0, 1080, 1350, 'bg'),
        // 双层边框
        rect(40, 40, 1000, 1270, 'none', { stroke: 'ink', strokeWidth: 6 }),
        rect(58, 58, 964, 1234, 'none', { stroke: 'ink', strokeWidth: 2 }),

        // 顶部标签
        rect(80, 90, 300, 54, 'accent'),
        text(80, 104, 300, 32, 'DESIGN BOOTCAMP', 20, 'bg', { align: 'center', letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        text(660, 104, 340, 32, 'NO. 03 / 招生简章', 20, 'ink', { align: 'right', letterSpacing: 3 }),

        // 巨型数字与徽章
        text(68, 168, 760, 260, '21 天', 230, 'accent', { fontWeight: 900, lineHeight: 1.08 }),
        circle(800, 176, 200, 'ink'),
        text(800, 236, 200, 56, '招生中', 42, 'bg', { align: 'center', fontWeight: 700, letterSpacing: 2 }),
        text(800, 300, 200, 26, 'ENROLL NOW', 17, 'bg', { align: 'center', letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),

        // 副标题
        text(80, 430, 920, 56, '从零到一，完成你的第一套品牌设计', 40, 'ink', { fontWeight: 700, letterSpacing: 1 }),
        line(80, 510, 920, 'ink', 3),

        // 三张课程卡片
        ...[
            ['01', '版式基础', '网格、字体与色彩，\n打好视觉基本功。'],
            ['02', '品牌实战', '从 Logo 到整套物料，\n做一次完整提案。'],
            ['03', '作品集辅导', '一对一复盘，\n结营带走 3 件作品。']
        ].flatMap(([no, title, desc], i): El[] => {
            const x = 80 + i * 305;
            return [
                rect(x + 8, 548, 290, 226, 'ink'),
                rect(x, 540, 290, 226, 'surface', { stroke: 'ink', strokeWidth: 3 }),
                text(x + 24, 562, 80, 44, no, 34, 'accent', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x + 24, 614, 250, 46, title, 32, 'ink', { fontWeight: 700 }),
                text(x + 24, 672, 250, 66, desc, 22, 'muted', { lineHeight: 1.5 })
            ];
        }),

        // 开课信息
        text(80, 812, 920, 36, '开课时间 · 03.08 开营 / 每周二、四、六 20:00', 26, 'ink', { fontWeight: 700, letterSpacing: 1 }),
        text(80, 856, 920, 32, '上课方式 · 线上直播 + 作业一对一点评', 22, 'muted', { letterSpacing: 1 }),

        // 早鸟价色带与二维码
        rect(80, 912, 610, 180, 'accent'),
        text(108, 936, 560, 72, '早鸟价 ¥ 699', 56, 'bg', { fontWeight: 900, letterSpacing: 1 }),
        text(108, 1024, 550, 34, '原价 ¥ 1299 · 3 月 1 日前报名立减 600', 22, 'bg', { opacity: 0.9 }),
        rect(716, 912, 204, 204, '#ffffff', { radius: 12, stroke: 'ink', strokeWidth: 3 }),
        { type: 'qr', x: 734, y: 930, w: 168, h: 168, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(700, 1128, 236, 30, '扫码咨询 · 锁定名额', 20, 'ink', { align: 'center', letterSpacing: 1 }),

        // 页脚
        line(80, 1196, 920, 'ink', 3),
        text(80, 1212, 700, 30, 'CANVAS DESIGN SCHOOL · 设计训练营', 18, 'ink', { letterSpacing: 3, opacity: 0.8 }),
        text(760, 1212, 240, 30, 'P. 08 / 14', 18, 'ink', { align: 'right', letterSpacing: 3, fontFamily: GROTESK, opacity: 0.8 })
    ]
};

/* ========================================================================
 * V45 声浪 Pro · 耳机新品（2:3 · 1200×1800）
 * ===================================================================== */
const sonic: VectorTemplate = {
    id: 'v-poster-sonic', no: 'V45', name: '声浪 Pro · 耳机新品', en: 'Sonic One Headphones',
    desc: '头戴耳机矢量插画 + 巨型 SONIC ONE 字标，深色科技底配冷光轨道环，参数条、首发价与预约二维码齐备，适合数码 3C 新品发布。',
    tags: ['新品发布', '数码', '科技', '2:3'],
    group: 'poster-plus', w: 1200, h: 1800,
    palettes: [
        pal('midnight', '午夜电蓝', '#0a0d14', '#111725', '#4f7bff', '#35e0ff', '#f2f5fb', '#8a94a8', '#1e2740'),
        pal('graphite', '石墨橙黑', '#101012', '#1a1a1e', '#ff5a3c', '#ffd23f', '#f5f3ee', '#8e8a82', '#26262b'),
        pal('silver', '银白蓝调', '#eceef2', '#f8f9fb', '#1f4fd8', '#ff6b4a', '#14161c', '#6c7280', '#d3d7e0'),
        pal('forest', '森绿冷萃', '#0e1a16', '#14261f', '#c8f169', '#6fe3c1', '#eff6ef', '#8aa398', '#1f3a30')
    ],
    elements: [
        rect(0, 0, 1200, 1800, 'bg'),
        // 两侧细线
        vline(110, 0, 1800, 'line', 1.5, { opacity: 0.8 }),
        vline(1088, 0, 1800, 'line', 1.5, { opacity: 0.8 }),

        // 页眉
        text(80, 56, 520, 38, 'SONIC ONE', 26, 'ink', { letterSpacing: 8, fontFamily: GROTESK, fontWeight: 700 }),
        text(760, 62, 360, 34, 'WIRELESS ANC · 2026', 20, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(80, 112, 1040, 'ink', 2),

        // 耳机插画
        ring(600, 560, 310, 'accent2', 2, { opacity: 0.45, dash: 'dashed' }),
        ring(600, 560, 240, 'accent', 30),
        rect(240, 560, 720, 380, 'bg'),
        rect(280, 540, 100, 200, 'surface', { radius: 48, stroke: 'accent', strokeWidth: 6 }),
        rect(302, 566, 56, 148, 'accent', { radius: 28 }),
        rect(820, 540, 100, 200, 'surface', { radius: 48, stroke: 'accent', strokeWidth: 6 }),
        rect(842, 566, 56, 148, 'accent', { radius: 28 }),
        ...dotMatrix(1100 - 14, 620, 1, 4, 0, 34, 'accent2', 8, { opacity: 0.7 }),

        // 产品名
        text(80, 796, 1040, 180, 'SONIC', 164, 'ink', { align: 'center', fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.04 }),
        text(80, 968, 1040, 180, 'ONE', 164, 'accent', { align: 'center', fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.04 }),

        // 参数三栏
        line(80, 1178, 1040, 'line', 1.5),
        ...[
            ['48H', '超长续航'],
            ['-42dB', '混合降噪'],
            ['40mm', '动圈单元']
        ].flatMap(([num, label], i): El[] => {
            const x = 80 + i * 340;
            return [
                text(x, 1198, 300, 50, num, 40, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
                text(x, 1252, 300, 30, label, 22, 'muted', { letterSpacing: 2 }),
                ...(i > 0 ? [vline(x - 30, 1202, 84, 'line', 1.5)] : [])
            ];
        }),

        // 首发价与预约
        text(80, 1330, 420, 30, 'NEW LAUNCH / 新品首发', 22, 'accent2', { letterSpacing: 5, fontFamily: GROTESK, fontWeight: 700 }),
        text(74, 1364, 380, 120, '¥ 899', 100, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
        text(80, 1494, 520, 34, '限量首发礼盒 · 送定制收纳包', 22, 'muted', { letterSpacing: 1 }),
        rect(900, 1310, 210, 210, '#ffffff', { radius: 16 }),
        { type: 'qr', x: 916, y: 1326, w: 178, h: 178, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(880, 1532, 250, 30, '扫码预约试听', 22, 'ink', { align: 'center', letterSpacing: 2 }),

        // 页脚
        text(80, 1606, 860, 30, '40MM DRIVER · BLUETOOTH 5.4 · 48H BATTERY · USB-C', 18, 'muted', { letterSpacing: 4, fontFamily: GROTESK }),
        line(80, 1676, 1040, 'line', 1.5),
        text(80, 1692, 760, 30, 'SONIC ONE · 声浪 Pro · 全部信息为虚构示例', 18, 'muted', { letterSpacing: 2 }),
        text(860, 1692, 260, 30, 'P. 09 / 14', 18, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V46 城市漫步 · 路线导览（1:2 · 900×1800）
 * ===================================================================== */
const cityWalk: VectorTemplate = {
    id: 'v-poster-citywalk', no: 'V46', name: '城市漫步 · 路线导览', en: 'City Walk Map',
    desc: '1:2 长图导览：手绘感街区地图 + 虚线路线串起 6 个打卡点与时间，底部集合信息与二维码，适合城市活动、文旅路线与周末企划。',
    tags: ['导览', '路线', '文旅', '1:2'],
    group: 'poster-plus', w: 900, h: 1800,
    palettes: [
        pal('kraft', '牛皮纸地图', '#efe7d8', '#faf5ea', '#d9482b', '#1f5d50', '#1e1c18', '#7b7263', '#d8ccb6'),
        pal('sky', '晴空蓝', '#e4eef5', '#f7fbfe', '#e8452c', '#1f4fd8', '#10203a', '#62758c', '#c8d9e6'),
        pal('sage', '草木绿', '#e9efe3', '#f7faf2', '#c25a2e', '#3f6a4c', '#1b241b', '#6b7a6a', '#cfdbc7'),
        pal('dusk', '夜色霓虹', '#17171c', '#20202a', '#ff6b4a', '#7be0c2', '#f4f1ea', '#8e8b95', '#2d2d3a')
    ],
    elements: [
        rect(0, 0, 900, 1800, 'bg'),
        // 页眉
        text(60, 50, 520, 38, 'CITY WALK · 城市漫步', 24, 'ink', { letterSpacing: 5, fontFamily: GROTESK, fontWeight: 700 }),
        text(560, 54, 280, 32, 'ROUTE 03 / 2026', 20, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),
        line(60, 100, 780, 'ink', 2),

        // 标题
        text(52, 124, 520, 380, '城市\n漫步', 170, 'ink', { fontWeight: 900, letterSpacing: 6, lineHeight: 1.08 }),
        circle(682, 168, 152, 'accent'),
        text(682, 200, 152, 60, '03', 46, 'bg', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
        text(682, 262, 152, 26, '号线', 20, 'bg', { align: 'center', letterSpacing: 4 }),
        text(560, 352, 280, 66, '全程 4.2 KM\n约 2 小时 · 6 个打卡点', 22, 'muted', { lineHeight: 1.55 }),

        // 路线地图面板
        rect(60, 540, 780, 840, 'surface', { radius: 24, stroke: 'line', strokeWidth: 2 }),
        ...[180, 300, 420, 540, 660, 780].map((x): El => vline(x, 562, 796, 'line', 1, { opacity: 0.85 })),
        ...[690, 830, 970, 1110, 1250].map((y): El => line(82, y, 736, 'line', 1, { opacity: 0.85 })),
        rect(600, 590, 190, 140, 'accent2', { radius: 18, opacity: 0.14 }),
        ellipse(120, 610, 170, 110, 'accent2', { opacity: 0.12 }),
        // 路线
        segment(150, 1200, 330, 1010, 'accent', 5, { dash: 'dashed' }),
        segment(330, 1010, 300, 760, 'accent', 5, { dash: 'dashed' }),
        segment(300, 760, 560, 690, 'accent', 5, { dash: 'dashed' }),
        segment(560, 690, 690, 960, 'accent', 5, { dash: 'dashed' }),
        segment(690, 960, 600, 1220, 'accent', 5, { dash: 'dashed' }),
        // 打卡点
        ...[
            [150, 1200, '01', '老城咖啡馆', '08:30 · 手冲与早餐', 190, 1176, 240, 'left'],
            [330, 1010, '02', '旧书店', '09:30 · 淘一本旧杂志', 370, 986, 250, 'left'],
            [300, 760, '03', '钟楼广场', '11:00 · 拍城市天际线', 340, 736, 250, 'left'],
            [560, 690, '04', '河畔市集', '13:00 · 午餐与手作摊', 600, 666, 230, 'left'],
            [690, 960, '05', '天台酒吧', '17:30 · 看日落喝一杯', 420, 936, 240, 'right'],
            [600, 1220, '06', '夜宵面馆', '19:30 · 热汤面收尾', 330, 1196, 240, 'right']
        ].flatMap(([cx, cy, no, name, note, lx, ly, lw, align]): El[] => [
            circle(Number(cx) - 27, Number(cy) - 27, 54, 'accent'),
            text(Number(cx) - 27, Number(cy) - 15, 54, 30, String(no), 22, 'bg', { align: 'center', fontFamily: GROTESK, fontWeight: 700 }),
            text(Number(lx), Number(ly), Number(lw), 36, String(name), 26, 'ink', { align: align as 'left' | 'right', fontWeight: 700 }),
            text(Number(lx), Number(ly) + 36, Number(lw), 28, String(note), 18, 'muted', { align: align as 'left' | 'right' })
        ]),
        // 图例
        line(92, 1322, 50, 'accent', 4, { dash: 'dashed' }),
        text(152, 1310, 300, 26, '步行路线 · 全程 4.2 KM', 18, 'muted', { letterSpacing: 1 }),
        text(540, 1310, 280, 26, 'MAP NOT TO SCALE', 16, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),

        // 底部文案与二维码
        text(60, 1420, 780, 104, '周末不知道去哪？\n跟着这条路线，把城市走慢一点。', 34, 'ink', { fontWeight: 700, lineHeight: 1.5 }),
        text(60, 1546, 780, 32, '集合地点 · 地铁 2 号线 老城站 B 口', 22, 'muted', { letterSpacing: 1 }),
        rect(60, 1586, 140, 140, '#ffffff', { radius: 16, stroke: 'line', strokeWidth: 1.5 }),
        { type: 'qr', x: 72, y: 1598, w: 116, h: 116, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(230, 1590, 440, 44, '扫码领取路线地图', 30, 'ink', { fontWeight: 700 }),
        text(230, 1646, 440, 70, '含沿途 12 家小店优惠\n每周六 10:00 发团', 22, 'muted', { lineHeight: 1.55 }),
        text(560, 1590, 280, 42, '免费参加', 30, 'accent', { align: 'right', fontWeight: 700, letterSpacing: 2 }),
        text(560, 1646, 280, 30, '限额 20 人', 20, 'muted', { align: 'right', letterSpacing: 1 }),

        // 页脚
        line(60, 1746, 780, 'line', 1.5),
        text(60, 1760, 700, 28, 'CITY WALK · 城市漫步计划 · 全部信息为虚构示例', 17, 'muted', { letterSpacing: 2 })
    ]
};

/* ========================================================================
 * V47 燃 · 健身工作室（3:4 · 1200×1600）
 * ===================================================================== */
const burn: VectorTemplate = {
    id: 'v-poster-burn', no: 'V47', name: '燃 · 健身工作室', en: 'Burn Fitness Studio',
    desc: '错位描边的巨型「燃」字与斜向速度线，三张团课卡片、新客首月色带与预约二维码，力量感十足，适合健身房、舞蹈与运动工作室。',
    tags: ['健身', '运动', '力量感', '3:4'],
    group: 'poster-plus', w: 1200, h: 1600,
    palettes: [
        pal('ember', '熔岩橙黑', '#141110', '#1e1917', '#ff5a2b', '#ffe14d', '#f7f1e8', '#97897c', '#30261f'),
        pal('cream', '米白朱砂', '#f4ede1', '#fbf7ef', '#e8412c', '#1d1c1a', '#191614', '#7c7266', '#ddd2c1'),
        pal('teal', '深青薄荷', '#0c1f22', '#123035', '#3fe0b0', '#ffd23f', '#eefaf6', '#84a8a4', '#1c3f44'),
        pal('steel', '钢灰橙红', '#e8eaee', '#f7f8fb', '#ff4d2e', '#14161c', '#14161c', '#6d7380', '#d2d6de')
    ],
    elements: [
        rect(0, 0, 1200, 1600, 'bg'),
        // 斜向速度线
        ...[0, 1, 2, 3, 4].map((i): El => rect(912 + i * 42, 130, 16, 470, 'accent', { rotation: 24, opacity: 0.9 })),
        ...dotMatrix(1090, 140, 2, 6, 26, 26, 'accent2', 6, { opacity: 0.8 }),

        // 页眉
        text(70, 54, 560, 38, 'BURN FITNESS STUDIO', 22, 'ink', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(760, 58, 370, 34, 'EST. 2026 · 上海', 20, 'muted', { align: 'right', letterSpacing: 3 }),
        line(70, 104, 1130, 'ink', 2),

        // 巨型「燃」错位描边
        text(58, 152, 620, 600, '燃', 540, 'ink', { fontWeight: 900, lineHeight: 1.05 }),
        text(40, 136, 620, 600, '燃', 540, 'accent', { fontWeight: 900, lineHeight: 1.05 }),

        // 右侧文案
        text(640, 190, 280, 220, '燃掉\n借口', 84, 'ink', { fontWeight: 900, letterSpacing: 2, lineHeight: 1.18 }),
        text(640, 416, 280, 30, 'BURN EXCUSES', 20, 'accent2', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        line(640, 456, 260, 'ink', 2),
        text(640, 474, 280, 96, '每周三节团课，\n新手也能跟上。', 26, 'muted', { lineHeight: 1.6 }),

        // 口号
        text(66, 770, 1080, 80, '把每一次训练，都练成底气。', 62, 'ink', { fontWeight: 900, letterSpacing: 2 }),

        // 三张团课卡片
        ...[
            ['MON / WED / FRI', '燃脂搏击', '45 分钟高强度间歇，\n把压力打出去。', '45 MIN · 新手友好'],
            ['TUE / THU / SAT', '力量塑形', '小重量多次数，\n练出紧致线条。', '50 MIN · 器械指导'],
            ['WED / SAT / SUN', '瑜伽拉伸', '呼吸与伸展，\n给身体放个假。', '60 MIN · 零基础可上']
        ].flatMap(([day, title, desc, meta], i): El[] => {
            const x = 70 + i * 360;
            return [
                rect(x, 890, 320, 250, 'surface', { radius: 20, stroke: 'line', strokeWidth: 1.5 }),
                rect(x + 24, 916, 44, 6, 'accent'),
                text(x + 24, 936, 270, 28, day, 18, 'muted', { letterSpacing: 3, fontFamily: GROTESK }),
                text(x + 24, 974, 270, 50, title, 38, 'ink', { fontWeight: 700 }),
                text(x + 24, 1034, 270, 72, desc, 22, 'muted', { lineHeight: 1.55 }),
                text(x + 24, 1100, 270, 28, meta, 18, 'accent2', { letterSpacing: 2, fontFamily: GROTESK, fontWeight: 700 })
            ];
        }),

        // 新客首月色带
        rect(70, 1190, 1060, 130, 'accent'),
        text(100, 1210, 620, 54, '新客首月 ¥ 299', 46, 'bg', { fontWeight: 900, letterSpacing: 1 }),
        text(100, 1272, 620, 34, '含 4 节团课 + 1 次体测 · 限首次到店', 22, 'bg', { opacity: 0.9 }),
        text(760, 1232, 340, 46, '扫码预约体验课', 32, 'bg', { align: 'right', fontWeight: 700, letterSpacing: 2 }),

        // 地址与二维码
        text(70, 1352, 760, 38, '静安区南京西路 1688 号 5F · 06:30 — 22:30', 22, 'ink', { letterSpacing: 1 }),
        text(70, 1398, 760, 34, '地铁 2 / 7 号线静安寺站 3 号口步行 3 分钟', 20, 'muted', { letterSpacing: 1 }),
        rect(944, 1344, 150, 150, '#ffffff', { radius: 14 }),
        { type: 'qr', x: 958, y: 1358, w: 122, h: 122, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(914, 1500, 210, 28, '扫码领体验课', 18, 'ink', { align: 'center', letterSpacing: 1 }),

        // 页脚
        line(70, 1534, 1130, 'line', 1.5),
        text(70, 1548, 760, 30, 'BURN FITNESS STUDIO · 全部信息为虚构示例', 18, 'muted', { letterSpacing: 2 }),
        text(860, 1548, 270, 30, 'P. 11 / 14', 18, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V48 山海之间 · 民宿海报（4:5 · 1080×1350）
 * ===================================================================== */
const seaside: VectorTemplate = {
    id: 'v-poster-seaside', no: 'V48', name: '山海之间 · 民宿海报', en: 'Between Hills & Sea',
    desc: '落日、层叠远山与海面反光的扁平矢量风景，配衬线大字「山海之间」和房价 / 卖点 / 预订二维码，安静治愈，适合民宿、旅行与度假产品。',
    tags: ['民宿', '旅行', '治愈', '4:5'],
    group: 'poster-plus', w: 1080, h: 1350,
    palettes: [
        pal('dawn', '晨曦蜜桃', '#f6e8d8', '#fff8ee', '#e2724a', '#2c5f6f', '#22303a', '#7d7368', '#e6d3bd'),
        pal('mist', '海雾蓝灰', '#e8eef0', '#f7fafb', '#e07a5f', '#3d5a6c', '#1f2d36', '#6f7f88', '#cfdbe0'),
        pal('night', '夜海深蓝', '#101c2c', '#16263a', '#f2a65a', '#7fc8d8', '#f1f5f8', '#8fa3b5', '#1e3247'),
        pal('olive', '橄榄暖阳', '#eef0e0', '#fafbf2', '#d9773f', '#4a6b4f', '#232b1f', '#6f7a68', '#d6dcc6')
    ],
    elements: [
        rect(0, 0, 1080, 1350, 'bg'),
        // 页眉
        text(70, 52, 540, 38, 'BETWEEN HILLS & SEA', 22, 'ink', { letterSpacing: 6, fontFamily: GROTESK, fontWeight: 700 }),
        text(720, 56, 290, 34, 'STAY · 2026', 20, 'muted', { align: 'right', letterSpacing: 4, fontFamily: GROTESK }),
        line(70, 100, 1010, 'ink', 2),

        // 标题
        text(58, 126, 920, 210, '山海之间', 180, 'ink', { fontFamily: SERIF, fontWeight: 700, letterSpacing: 6, lineHeight: 1.12 }),
        text(70, 344, 560, 44, '把日子过慢一点。', 32, 'muted', { letterSpacing: 3 }),

        // 落日、云与远山
        circle(720, 510, 250, 'accent'),
        rect(160, 408, 54, 30, 'surface', { radius: 15, opacity: 0.92 }),
        rect(126, 428, 96, 30, 'surface', { radius: 15, opacity: 0.92 }),
        rect(96, 448, 210, 30, 'surface', { radius: 15, opacity: 0.92 }),
        rect(322, 480, 58, 24, 'surface', { radius: 12, opacity: 0.8 }),
        rect(298, 498, 132, 24, 'surface', { radius: 12, opacity: 0.8 }),
        triangle(0, 596, 620, 190, 'accent2', 58, { opacity: 0.2 }),
        triangle(300, 630, 560, 170, 'accent2', 44, { opacity: 0.34 }),
        triangle(0, 650, 360, 140, 'accent2', 70, { opacity: 0.94 }),
        triangle(760, 660, 320, 130, 'accent2', 30, { opacity: 0.94 }),
        rect(0, 780, 1080, 100, 'accent2'),
        // 海面反光与波纹
        rect(775, 800, 140, 8, 'accent', { radius: 4, opacity: 0.85 }),
        rect(795, 824, 100, 8, 'accent', { radius: 4, opacity: 0.7 }),
        rect(820, 848, 50, 8, 'accent', { radius: 4, opacity: 0.55 }),
        ...[
            [80, 812, 120], [240, 840, 80], [400, 808, 100], [540, 846, 140], [980, 822, 70]
        ].flatMap(([x, y, w]): El[] => [rect(x, y, w, 5, 'surface', { radius: 2.5, opacity: 0.45 })]),

        // 底部信息面板
        rect(0, 880, 1080, 470, 'surface'),
        text(70, 914, 580, 58, '海景大床房 · 含双早', 44, 'ink', { fontWeight: 700, letterSpacing: 2 }),
        text(70, 978, 580, 34, '推窗见海，步行 3 分钟到沙滩', 24, 'muted', { letterSpacing: 1 }),
        text(66, 1008, 320, 112, '¥ 688', 86, 'ink', { fontFamily: GROTESK, fontWeight: 700 }),
        text(300, 1064, 180, 34, '起 / 晚', 24, 'muted', { letterSpacing: 1 }),
        rect(880, 924, 150, 150, '#ffffff', { radius: 14, stroke: 'line', strokeWidth: 1.5 }),
        { type: 'qr', x: 894, y: 938, w: 122, h: 122, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(860, 1082, 190, 28, '扫码预订', 20, 'muted', { align: 'center', letterSpacing: 2 }),

        // 三个卖点
        line(70, 1140, 1010, 'line', 1.5),
        ...[
            ['海景露台', '每间房都带观景阳台'],
            ['在地早餐', '本地食材，现做现吃'],
            ['接送服务', '高铁站免费接送']
        ].flatMap(([title, desc], i): El[] => {
            const x = 70 + i * 330;
            return [
                text(x, 1160, 300, 40, title, 28, 'ink', { fontWeight: 700, letterSpacing: 1 }),
                text(x, 1204, 310, 30, desc, 20, 'muted')
            ];
        }),

        // 页脚
        line(70, 1266, 1010, 'line', 1.5),
        text(70, 1280, 760, 30, 'BETWEEN HILLS & SEA · 预订电话 0580-888 1688', 18, 'muted', { letterSpacing: 2 }),
        text(800, 1280, 210, 30, 'P. 12 / 14', 18, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V49 之间 · 当代艺术展（2:3 · 1200×1800）
 * ===================================================================== */
const exhibit: VectorTemplate = {
    id: 'v-poster-exhibit', no: 'V49', name: '之间 · 当代艺术展', en: 'In-Between Exhibition',
    desc: '圆、方、环的几何构成配衬线巨字「之间」与 IN-BETWEEN，画廊留白与细线框，展期、策展人、票价与预约二维码齐全，适合艺术展与品牌展陈。',
    tags: ['艺术展', '几何', '画廊', '2:3'],
    group: 'poster-plus', w: 1200, h: 1800,
    palettes: [
        pal('bone', '骨白朱红', '#efede6', '#ffffff', '#e2482f', '#1d1d1f', '#161618', '#75726b', '#d8d5cc'),
        pal('cobalt', '深蓝鎏金', '#16224f', '#1f2f66', '#ffcf5c', '#f4f1e8', '#f4f1e8', '#9aa5c8', '#2a3a75'),
        pal('sage', '灰绿陶土', '#dfe5d8', '#f2f5ee', '#d4552d', '#22301f', '#1c2419', '#6b7565', '#c9d2c0'),
        pal('blush', '藕粉酒红', '#f4e4e0', '#fdf4f1', '#b03a4a', '#2a1c22', '#241619', '#8a6f73', '#e5cfca')
    ],
    elements: [
        rect(0, 0, 1200, 1800, 'bg'),
        ...cornerMarks(50, 50, 1100, 1700, 26, 'ink', 2).map(e => ({ ...e, opacity: 0.55 })),

        // 页眉
        text(80, 80, 600, 36, 'CONTEMPORARY ART EXHIBITION', 22, 'ink', { letterSpacing: 5, fontFamily: GROTESK, fontWeight: 700 }),
        text(720, 84, 400, 32, '2026.09.12 — 10.08', 20, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),

        // 几何主视觉
        vline(120, 190, 590, 'ink', 2),
        circle(260, 200, 500, 'accent'),
        rect(600, 370, 360, 360, 'accent2'),
        ring(600, 550, 180, 'bg', 16),
        ...dotMatrix(880, 250, 5, 4, 26, 26, 'ink', 5, { opacity: 0.55 }),
        line(120, 790, 960, 'ink', 2),

        // 标题
        text(66, 818, 720, 350, '之间', 300, 'ink', { fontFamily: SERIF, fontWeight: 700, letterSpacing: 10, lineHeight: 1.12 }),
        text(80, 1178, 1040, 110, 'IN-BETWEEN', 90, 'accent', { letterSpacing: 2, fontFamily: DISPLAY, fontWeight: 700, lineHeight: 1.05 }),

        // 展览信息
        text(80, 1304, 1040, 100, '从材料到观念，在可见与不可见之间，\n重新讨论日常物的边界。', 28, 'muted', { lineHeight: 1.65 }),
        text(80, 1424, 600, 38, '策展人 · 林知远 / 参展艺术家 12 位', 26, 'ink', { fontWeight: 700 }),
        text(80, 1474, 600, 34, '西岸艺术中心 · B 馆 2F · 10:00 — 18:00', 22, 'muted', { letterSpacing: 1 }),

        // 票务与二维码
        line(80, 1540, 1040, 'ink', 2),
        rect(80, 1566, 140, 140, '#ffffff', { radius: 14, stroke: 'line', strokeWidth: 1.5 }),
        { type: 'qr', x: 92, y: 1578, w: 116, h: 116, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(250, 1570, 520, 42, '扫码预约观展', 30, 'ink', { fontWeight: 700 }),
        text(250, 1622, 520, 70, '早鸟票 ¥ 60 · 现场 ¥ 80\n学生 / 老人半价 · 周一闭馆', 22, 'muted', { lineHeight: 1.55 }),
        text(780, 1570, 340, 42, '每日 14:00 导览', 28, 'accent', { align: 'right', fontWeight: 700, letterSpacing: 1 }),
        text(780, 1622, 340, 30, '免费 · 无需预约', 20, 'muted', { align: 'right', letterSpacing: 1 }),

        // 页脚
        text(80, 1748, 760, 28, 'IN-BETWEEN · 当代艺术展 · 全部信息为虚构示例', 17, 'muted', { letterSpacing: 2 }),
        text(860, 1748, 260, 28, 'P. 13 / 14', 17, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

/* ========================================================================
 * V50 会员日 · 年度大促（1:1 · 1080×1080）
 * ===================================================================== */
const membersDay: VectorTemplate = {
    id: 'v-poster-membersday', no: 'V50', name: '会员日 · 年度大促', en: 'Members Day Sale',
    desc: '爆炸星形「5 折」主视觉、满减三档优惠券与领券二维码，红黄撞色醒目直接，适合电商大促、门店会员日与节日促销。',
    tags: ['大促', '会员日', '促销', '1:1'],
    group: 'poster-plus', w: 1080, h: 1080,
    palettes: [
        pal('tomato', '番茄奶油', '#fff3e6', '#ffffff', '#e8412c', '#1b1412', '#1b1412', '#7d6c60', '#f0dcc9'),
        pal('midnight', '午夜金橙', '#14151c', '#1e2029', '#ff5a3c', '#ffcf3f', '#f6f2e8', '#8f8f9c', '#2f3140'),
        pal('cream', '奶油朱红', '#f6efe2', '#ffffff', '#e0392b', '#1a1a1a', '#1a1a1a', '#7a7368', '#e0d6c4'),
        pal('violet', '紫夜玫红', '#241456', '#2f1d6b', '#e64a7e', '#ffd23f', '#f5f0ff', '#a79bd6', '#3f2d86')
    ],
    elements: [
        rect(0, 0, 1080, 1080, 'bg'),
        // 页眉
        text(60, 48, 600, 38, 'MEMBERS DAY · 年度会员日', 24, 'ink', { letterSpacing: 4, fontFamily: GROTESK, fontWeight: 700 }),
        text(700, 52, 320, 34, '07.18 — 07.20', 22, 'ink', { align: 'right', letterSpacing: 3, fontFamily: GROTESK }),
        line(60, 96, 1020, 'ink', 2),

        // 爆炸星形主视觉
        star(290, 104, 500, 'accent', 20, 82),
        text(290, 208, 500, 240, '5 折', 220, '#ffffff', { align: 'center', fontWeight: 900, lineHeight: 1.08 }),
        text(290, 444, 500, 44, '全 场 通 用', 34, '#ffffff', { align: 'center', fontWeight: 700, letterSpacing: 10 }),

        // 两侧信息
        text(60, 216, 210, 140, '限时\n3 天', 56, 'ink', { fontWeight: 900, lineHeight: 1.2, letterSpacing: 2 }),
        text(60, 372, 210, 60, '07.18 00:00\n— 07.20 24:00', 20, 'muted', { lineHeight: 1.55 }),
        text(820, 216, 200, 140, '会员\n专享', 56, 'ink', { fontWeight: 900, lineHeight: 1.2, letterSpacing: 2 }),
        text(820, 372, 200, 60, '全场包邮\n积分双倍', 20, 'muted', { lineHeight: 1.55 }),

        // 利益点
        text(60, 634, 960, 66, '充 500 送 100 · 满减可叠加', 46, 'ink', { fontWeight: 900, letterSpacing: 2 }),

        // 满减券
        rect(60, 730, 960, 120, 'surface', { radius: 16, stroke: 'line', strokeWidth: 1.5 }),
        ...[
            ['满 300 减 50', '全场通用'],
            ['满 600 减 120', '新品可用'],
            ['满 1000 减 220', '会员再加赠']
        ].flatMap(([title, sub], i): El[] => {
            const x = 92 + i * 320;
            return [
                text(x, 758, 280, 46, title, 32, 'ink', { fontWeight: 700 }),
                text(x, 806, 280, 30, sub, 20, 'muted', { letterSpacing: 1 }),
                ...(i > 0 ? [vline(x - 24, 756, 68, 'line', 1.5)] : [])
            ];
        }),

        // 领券与页脚
        rect(60, 890, 132, 132, '#ffffff', { radius: 14, stroke: 'line', strokeWidth: 1.5 }),
        { type: 'qr', x: 74, y: 904, w: 104, h: 104, qrText: QR_DEMO_URL, qrDark: '#141414' },
        text(220, 894, 520, 44, '扫码领券 · 进入会员中心', 30, 'ink', { fontWeight: 700 }),
        text(220, 948, 520, 32, '优惠券自动到账，结算时自动抵扣', 20, 'muted', { letterSpacing: 1 }),
        text(720, 894, 300, 44, '全场包邮', 32, 'accent2', { align: 'right', fontWeight: 700, letterSpacing: 2 }),
        text(720, 948, 300, 32, '满 99 元免运费', 20, 'muted', { align: 'right', letterSpacing: 1 }),
        text(60, 1040, 700, 26, 'MEMBERS DAY 2026 · 全部信息为虚构示例', 16, 'muted', { letterSpacing: 2 }),
        text(760, 1040, 260, 26, 'P. 14 / 14', 16, 'muted', { align: 'right', letterSpacing: 3, fontFamily: GROTESK })
    ]
};

export const POSTER_TEMPLATES_2: VectorTemplate[] = [
    manifesto, bootcamp, sonic, cityWalk, burn, seaside, exhibit, membersDay
];
