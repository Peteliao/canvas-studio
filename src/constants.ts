import type { BlendMode, CurveNodeType, ElementType, FillMode, FontWeight, LengthUnit, LineCapStyle, LineStyle, Shadow, ShadowType, StrokeAlign, StrokeStyle, TextAlign } from './types';
import { blobPoints, splashPoints, wavePoints } from './fluid';

/** 图片解码缓存：放在无循环依赖的基础常量模块，避免 utils ↔ state → model 初始化 TDZ */
export const imageCache = new Map<string, HTMLImageElement>();    // dataURL -> HTMLImageElement

export const VERSION = 4;
export const COMPAT_VERSIONS = [2, 3, 4];   // v2 旧格式 / v3 单段曲线 / v4 多节点贝塞尔
/** 文本排版修订号：升级后自动强制重测已有文档，修复旧版本残留的空行 / 错误高度 */
export const TEXT_LAYOUT_REV = 2;
export const TEXT_LAYOUT_REV_KEY = 'canvas_text_layout_rev';
export const STORAGE_KEY = 'canvas_autosave_v2';
export const LEGACY_KEY = 'canvas_autosave_v1';
export const SETTINGS_KEY = 'canvas_studio_settings_v3';
export const FAV_KEY = 'canvas-studio-tpl-favorites';
export const SELFTEST_KEY = '__selftest__';
export const DB_NAME = 'CanvasAssetsDB';
export const DB_STORE = 'assets';              // 旧版：资源 ID -> dataURL（启动时迁移后清空）
export const DB_BLOBS = 'blobs';               // 内容哈希 -> Blob（同一张图只存一份）
export const DB_ALIASES = 'assetAliases';      // 资源 ID -> 内容哈希
export const DB_PROJECTS = 'projects';
export const DB_VERSIONS = 'versions';
export const DB_FONTS = 'fonts';                // 自定义字体（仅本机，不进项目包）
export const DB_AUTOSAVE = 'autosave';          // 当前工作区最新状态（替代 localStorage 自动保存）
export const AUTOSAVE_ID = 'current';
export const OCR_NO_PRELOAD_KEY = 'canvas-studio-ocr-no-autopreload';
export const CACHE_PREFIX = 'canvas-studio-';
export const MAX_HISTORY = 50;
export const MAX_EXPORT_PIXELS = 16 * 1000 * 1000;
export const MAX_CANVAS_SIDE = 20000;
export const CSS_PIXELS_PER_INCH = 96;
export const LENGTH_UNIT_PX: Record<LengthUnit, number> = {
    px: 1,
    mm: CSS_PIXELS_PER_INCH / 25.4,
    cm: CSS_PIXELS_PER_INCH / 2.54,
    in: CSS_PIXELS_PER_INCH
};
export const LENGTH_UNIT_OPTIONS: readonly { value: LengthUnit; label: string }[] = [
    { value: 'px', label: 'px' },
    { value: 'mm', label: '毫米' },
    { value: 'cm', label: '厘米' },
    { value: 'in', label: '英寸' }
];
export const MOVE_STEP_MAX_PX = 10000;

export function isLengthUnit(value: string): value is LengthUnit {
    return LENGTH_UNIT_OPTIONS.some(u => u.value === value);
}
export function lengthToPx(value: number, unit: LengthUnit): number {
    return value * LENGTH_UNIT_PX[unit];
}
/** 默认画布：A4 纵向 210×297mm @ 96dpi。保留毫米换算精度（px 仅保留 2 位小数），px 模式下界面再取整显示 */
export const DEFAULT_CANVAS_WIDTH = Math.round(lengthToPx(210, 'mm') * 100) / 100;
export const DEFAULT_CANVAS_HEIGHT = Math.round(lengthToPx(297, 'mm') * 100) / 100;
export function pxToLength(px: number, unit: LengthUnit): number {
    return px / LENGTH_UNIT_PX[unit];
}
/** 步长输入（指定单位）→ 内部像素位移；非法或越界输入做安全收敛 */
export function moveStepPxFromInput(raw: string, unit: LengthUnit): number {
    const parsed = raw.trim() === '' ? NaN : Number(raw);
    const minPx = lengthToPx(0.01, unit);
    const px = Number.isFinite(parsed) ? lengthToPx(parsed, unit) : minPx;
    return Math.round(Math.min(MOVE_STEP_MAX_PX, Math.max(minPx, px)) * 10000) / 10000;
}
export function moveStepInputLimits(unit: LengthUnit): { min: string; max: string; step: string } {
    const max = Number(pxToLength(MOVE_STEP_MAX_PX, unit).toFixed(2));
    return {
        min: '0.01',
        max: String(max),
        step: unit === 'px' ? '1' : unit === 'in' ? '0.05' : '0.1'
    };
}
export function formatMoveStepInput(px: number, unit: LengthUnit): string {
    return String(Number(pxToLength(px, unit).toFixed(4)));
}
/** 标注标签上的长度文本（数值部分，不含单位）：px 沿用整数，物理单位保留两位小数 */
export function formatLengthDisplay(px: number, unit: LengthUnit): string {
    return unit === 'px' ? String(Math.round(px)) : String(Number(pxToLength(px, unit).toFixed(2)));
}
/** 点击标注进入编辑态时的初值；Esc 回退仍使用调用方保存的精确 px */
export function formatLengthEdit(px: number, unit: LengthUnit): string {
    return String(Number(pxToLength(px, unit).toFixed(2)));
}
/** 用户输入（当前单位）→ px；空串或非法数字回退到 fallbackPx。允许负值以兼容间距/对齐差 */
export function lengthInputToPx(raw: string, fallbackPx: number, unit: LengthUnit): number {
    const n = raw.trim() === '' ? NaN : Number(raw);
    return Number.isFinite(n) ? lengthToPx(n, unit) : fallbackPx;
}

/** 物理纸张预设不取整到像素整数（否则 210mm 会变 793.7→794px，反算成 210.08mm），保留 0.01px 精度 */
const mmToCanvasPx = (mm: number): number => Math.round(lengthToPx(mm, 'mm') * 100) / 100;
export interface CanvasSizePreset { label: string; w: number; h: number; spec?: string; }
export interface CanvasPresetGroup { label: string; items: CanvasSizePreset[]; }

/** 国内外常用纸张、开本、证件照、社媒与屏幕尺寸；纸张按物理毫米/英寸折算，印刷组单独标注 300dpi */
export const CANVAS_PRESET_GROUPS: readonly CanvasPresetGroup[] = [
    {
        label: '国际标准纸张（A / B 系列 · 96dpi）',
        items: [
            { label: 'A4 纵向（默认）', w: DEFAULT_CANVAS_WIDTH, h: DEFAULT_CANVAS_HEIGHT, spec: '210×297mm' },
            { label: 'A4 横向', w: DEFAULT_CANVAS_HEIGHT, h: DEFAULT_CANVAS_WIDTH, spec: '297×210mm' },
            { label: 'A3 纵向', w: mmToCanvasPx(297), h: mmToCanvasPx(420), spec: '297×420mm' },
            { label: 'A3 横向', w: mmToCanvasPx(420), h: mmToCanvasPx(297), spec: '420×297mm' },
            { label: 'A2 纵向', w: mmToCanvasPx(420), h: mmToCanvasPx(594), spec: '420×594mm' },
            { label: 'A5 纵向', w: mmToCanvasPx(148), h: mmToCanvasPx(210), spec: '148×210mm' },
            { label: 'A6 纵向', w: mmToCanvasPx(105), h: mmToCanvasPx(148), spec: '105×148mm' },
            { label: 'ISO B5 纵向', w: mmToCanvasPx(176), h: mmToCanvasPx(250), spec: '176×250mm' }
        ]
    },
    {
        label: '国内开本与印刷物料',
        items: [
            { label: '大度 16 开', w: mmToCanvasPx(210), h: mmToCanvasPx(285), spec: '210×285mm' },
            { label: '正度 16 开', w: mmToCanvasPx(185), h: mmToCanvasPx(260), spec: '185×260mm' },
            { label: '大度 32 开', w: mmToCanvasPx(140), h: mmToCanvasPx(203), spec: '140×203mm' },
            { label: '正度 32 开', w: mmToCanvasPx(130), h: mmToCanvasPx(185), spec: '130×185mm' },
            { label: '名片 横版', w: mmToCanvasPx(90), h: mmToCanvasPx(54), spec: '90×54mm' },
            { label: '名片 竖版', w: mmToCanvasPx(54), h: mmToCanvasPx(90), spec: '54×90mm' },
            { label: '一寸证件照 300dpi', w: 295, h: 413, spec: '25×35mm' },
            { label: '两寸证件照 300dpi', w: 413, h: 579, spec: '35×49mm' }
        ]
    },
    {
        label: '北美常用纸张（96dpi）',
        items: [
            { label: 'US Letter 纵向', w: Math.round(lengthToPx(8.5, 'in')), h: Math.round(lengthToPx(11, 'in')), spec: '8.5×11in' },
            { label: 'US Letter 横向', w: Math.round(lengthToPx(11, 'in')), h: Math.round(lengthToPx(8.5, 'in')), spec: '11×8.5in' },
            { label: 'US Legal 纵向', w: Math.round(lengthToPx(8.5, 'in')), h: Math.round(lengthToPx(14, 'in')), spec: '8.5×14in' },
            { label: 'Tabloid / Ledger', w: Math.round(lengthToPx(11, 'in')), h: Math.round(lengthToPx(17, 'in')), spec: '11×17in' }
        ]
    },
    {
        label: '高清印刷输出（300dpi）',
        items: [
            { label: 'A4 300dpi 纵向', w: 2480, h: 3508, spec: '210×297mm' },
            { label: 'A4 300dpi 横向', w: 3508, h: 2480, spec: '297×210mm' },
            { label: 'A3 300dpi 纵向', w: 3508, h: 4961, spec: '297×420mm' },
            { label: 'A5 300dpi 纵向', w: 1748, h: 2480, spec: '148×210mm' },
            { label: 'US Letter 300dpi', w: 2550, h: 3300, spec: '8.5×11in' }
        ]
    },
    {
        label: '社媒、电商与国内平台',
        items: [
            { label: '小红书 3:4', w: 1080, h: 1440 },
            { label: '方形社媒 1:1', w: 1080, h: 1080 },
            { label: '竖屏海报 / 抖音 9:16', w: 1080, h: 1920 },
            { label: '微信公众号首图 2.35:1', w: 900, h: 383 },
            { label: '微信公众号次图', w: 500, h: 500 },
            { label: '社交分享卡片 1.91:1', w: 1200, h: 630 },
            { label: '电商方图', w: 800, h: 800 },
            { label: '电商详情页宽', w: 750, h: 1334 }
        ]
    },
    {
        label: '屏幕与视频',
        items: [
            { label: 'Full HD 1080p', w: 1920, h: 1080 },
            { label: 'QHD 2K', w: 2560, h: 1440 },
            { label: 'UHD 4K', w: 3840, h: 2160 },
            { label: '笔记本 16:10', w: 1920, h: 1200 },
            { label: 'iPad 横向 4:3', w: 2048, h: 1536 }
        ]
    }
];
export function canvasPresetOptionLabel(item: CanvasSizePreset): string {
    return `${item.label} · ${item.spec || `${item.w}×${item.h}`}`;
}
export function canvasPresetValue(item: CanvasSizePreset): string {
    return `${item.w}x${item.h}`;
}
export function findCanvasPresetBySize(wPx: number, hPx: number, tolerancePx = 0.05): CanvasSizePreset | undefined {
    return CANVAS_PRESET_GROUPS.flatMap(g => g.items).find(p => Math.abs(p.w - wPx) <= tolerancePx && Math.abs(p.h - hPx) <= tolerancePx);
}

export const MIN_ZOOM = 0.1, MAX_ZOOM = 8;
export const SVG_NS = 'http://www.w3.org/2000/svg';

export const VECTOR_SHAPE_TYPES: ElementType[] = ['hexagon', 'pentagon', 'diamond', 'trapezoid', 'parallelogram', 'cross',
    'semicircle', 'heart', 'cloud', 'moon', 'speech', 'drop'];
/** 透明特效专用流体形状（不进普通形状库，由左侧「特效」菜单调用） */
export const FLUID_SHAPE_TYPES: ElementType[] = ['blob', 'wave', 'splash'];
export const TYPES: ElementType[] = ['rect', 'circle', 'triangle', 'star', 'arrow', 'line', 'curve', 'text', 'image', 'boolean',
    ...VECTOR_SHAPE_TYPES, ...FLUID_SHAPE_TYPES, 'table', 'dimension'];
export const FILL_MODES: FillMode[] = ['solid', 'linear', 'radial', 'conic'];
export const LINE_STYLES: LineStyle[] = ['solid', 'dashed', 'dotted', 'wavy'];
export const LINE_CAP_STYLES: LineCapStyle[] = ['none', 'arrow', 'arrowSolid', 'arrowWide', 'chevronDouble',
    'triangle', 'triangleHollow', 'bar', 'square', 'squareHollow', 'circle', 'circleHollow', 'diamond', 'diamondHollow'];
export const LINE_CAP_LABELS: Record<LineCapStyle, string> = {
    none: '无', arrow: '开口箭头', arrowSolid: '实心箭头', arrowWide: '宽箭头', chevronDouble: '双箭头',
    triangle: '实心三角', triangleHollow: '空心三角', bar: '端线', square: '实心方块', squareHollow: '空心方块',
    circle: '实心圆点', circleHollow: '空心圆', diamond: '实心菱形', diamondHollow: '空心菱形'
};
export const TEXT_ALIGNS: TextAlign[] = ['left', 'center', 'right', 'justify'];
export const STROKE_STYLES: StrokeStyle[] = ['solid', 'dashed', 'dotted'];
export const STROKE_ALIGNS: StrokeAlign[] = ['outside', 'center', 'inside'];
export const STROKE_ALIGN_LABELS: Record<StrokeAlign, string> = { outside: '居外', center: '居中', inside: '居内' };
export const SHADOW_TYPES: ShadowType[] = ['drop', 'glow'];
export const BLEND_MODES: BlendMode[] = ['normal', 'multiply', 'screen', 'soft-light', 'overlay', 'darken', 'lighten', 'difference'];
export const TYPE_LABELS: Record<ElementType | 'group', string> = { rect: '矩形', circle: '圆形', triangle: '三角形', star: '五角星', arrow: '箭头', line: '线条', curve: '曲线', text: '文本', image: '图片', boolean: '布尔图形', group: '组合',
    hexagon: '六边形', pentagon: '五边形', diamond: '菱形', trapezoid: '梯形', parallelogram: '平行四边形', cross: '十字',
    semicircle: '半圆', heart: '心形', cloud: '云朵', moon: '月牙', speech: '对话气泡', drop: '水滴',
    blob: '流体', wave: '波浪', splash: '水花', table: '表格', dimension: '标注' };
// 多边形形状的图标由 POLYGON_POINTS 实时生成，其余类型使用 SVG 符号
export const TYPE_ICONS: Partial<Record<ElementType, string>> = { rect: 'square', circle: 'circle', triangle: 'triangle', star: 'star', arrow: 'arrow', line: 'line', curve: 'curve', text: 'font', image: 'image', boolean: 'union', table: 'table', dimension: 'dimension' };
export const EXPORT_BLEND: Record<string, GlobalCompositeOperation> = { multiply: 'multiply', screen: 'screen', 'soft-light': 'soft-light', overlay: 'overlay', darken: 'darken', lighten: 'lighten', difference: 'difference' };
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;
export const DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|webp|bmp|avif|x-icon|svg\+xml)(;charset=[A-Za-z0-9._-]+)?(;base64,[A-Za-z0-9+/=\s]+|,(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-fA-F]{2})*)$/i;

export const POLYGON_POINTS: Record<string, [number, number][]> = {
    triangle: [[50, 0], [0, 100], [100, 100]],
    star: [[50, 0], [61, 35], [98, 35], [68, 57], [79, 91], [50, 70], [21, 91], [32, 57], [2, 35], [39, 35]],
    arrow: [[0, 20], [60, 20], [60, 0], [100, 50], [60, 100], [60, 80], [0, 80]],
    hexagon: [[50, 0], [93.3, 25], [93.3, 75], [50, 100], [6.7, 75], [6.7, 25]],
    pentagon: [[50, 0], [100, 36], [81, 100], [19, 100], [0, 36]],
    diamond: [[50, 0], [100, 50], [50, 100], [0, 50]],
    trapezoid: [[22, 0], [78, 0], [100, 100], [0, 100]],
    parallelogram: [[25, 0], [100, 0], [75, 100], [0, 100]],
    cross: [[35, 0], [65, 0], [65, 35], [100, 35], [100, 65], [65, 65], [65, 100], [35, 100], [35, 65], [0, 65], [0, 35], [35, 35]],
    semicircle: [[0, 100], [0.4, 86.9], [1.7, 74.1], [3.8, 61.7], [6.7, 50], [10.3, 39.1], [14.6, 29.3], [19.6, 20.7], [25, 13.4], [30.9, 7.6], [37.1, 3.4], [43.5, 0.9], [50, 0], [56.5, 0.9], [62.9, 3.4], [69.1, 7.6], [75, 13.4], [80.4, 20.7], [85.4, 29.3], [89.7, 39.1], [93.3, 50], [96.2, 61.7], [98.3, 74.1], [99.6, 86.9], [100, 100]],
    heart: [[50, 27.4], [50.1, 26.3], [50.8, 23.4], [52.7, 19.3], [56, 14.6], [60.8, 10.4], [67, 7.6], [74, 6.6], [81.2, 7.9], [87.9, 11.3], [93.3, 16.6], [96.8, 23.1], [98, 30.4], [96.8, 37.9], [93.3, 45.2], [87.9, 52.2], [81.2, 58.9], [74, 65.2], [67, 71.2], [60.8, 76.9], [56, 82.2], [52.7, 86.7], [50.8, 90.3], [50.1, 92.6], [50, 93.4], [49.9, 92.6], [49.2, 90.3], [47.3, 86.7], [44, 82.2], [39.2, 76.9], [33, 71.2], [26, 65.2], [18.8, 58.9], [12.1, 52.2], [6.7, 45.2], [3.2, 37.9], [2, 30.4], [3.2, 23.1], [6.7, 16.6], [12.1, 11.3], [18.8, 7.9], [26, 6.6], [33, 7.6], [39.2, 10.4], [44, 14.6], [47.3, 19.3], [49.2, 23.4], [49.9, 26.3], [50, 27.4]],
    cloud: [[19.3, 94.2], [14.9, 93.7], [11.1, 92.2], [7.9, 89.7], [5.3, 86.6], [3.5, 82.8], [2.4, 78.6], [2, 74], [2.5, 69.2], [3.8, 64.3], [6, 59.5], [3.9, 53.8], [2.9, 48.3], [3, 43.1], [3.9, 38.4], [5.7, 34.2], [8.2, 30.9], [11.4, 28.4], [15.1, 27], [19.2, 26.8], [23.7, 27.9], [25.5, 20.1], [28.3, 13.6], [31.7, 8.5], [35.6, 4.8], [39.8, 2.7], [44.1, 2], [48.5, 2.9], [52.5, 5.4], [56.2, 9.5], [59.2, 15.3], [62.8, 10.4], [66.7, 7.2], [70.7, 5.6], [74.8, 5.4], [78.6, 6.6], [82, 9.2], [84.9, 12.9], [86.9, 17.9], [88.1, 24], [88, 31.1], [91.6, 33.7], [94.4, 37.5], [96.4, 42.3], [97.6, 47.8], [98, 53.6], [97.6, 59.5], [96.4, 65.2], [94.4, 70.5], [91.6, 75], [88, 78.5], [88.2, 83], [87.6, 87.1], [86.3, 90.6], [84.4, 93.6], [81.9, 95.8], [79.1, 97.3], [75.9, 98], [72.6, 97.8], [69.2, 96.5], [65.8, 94.2], [19.3, 94.2]],
    moon: [[98, 6.2], [88.9, 3.9], [79.4, 2.5], [69.8, 2], [60.1, 2.5], [50.7, 4], [41.6, 6.4], [33.1, 9.7], [25.4, 13.8], [18.5, 18.6], [12.7, 24.1], [8.1, 30.1], [4.7, 36.5], [2.7, 43.2], [2, 50], [2.7, 56.8], [4.7, 63.5], [8.1, 69.9], [12.7, 75.9], [18.5, 81.4], [25.4, 86.2], [33.1, 90.3], [41.6, 93.6], [50.7, 96], [60.1, 97.5], [69.8, 98], [79.4, 97.5], [88.9, 96.1], [98, 93.8], [91.5, 93.1], [85.2, 91.9], [79, 90.3], [73.2, 88.2], [67.7, 85.7], [62.5, 82.8], [57.9, 79.5], [53.7, 76], [50.2, 72.1], [47.2, 68], [44.8, 63.7], [43.1, 59.2], [42.1, 54.6], [41.7, 50], [42.1, 45.4], [43.1, 40.8], [44.8, 36.3], [47.2, 32], [50.2, 27.9], [53.7, 24], [57.9, 20.5], [62.5, 17.2], [67.7, 14.3], [73.2, 11.8], [79, 9.7], [85.2, 8.1], [91.5, 6.9], [98, 6.2]],
    speech: [[16.6, 2], [25, 2], [33.3, 2], [41.7, 2], [50, 2], [58.3, 2], [66.7, 2], [75, 2], [83.4, 2], [86.8, 2.2], [89.8, 2.9], [92.3, 4], [94.3, 5.6], [95.9, 7.6], [97.1, 10.1], [97.8, 13.1], [98, 16.5], [98, 24.4], [98, 32.3], [98, 40.2], [98, 48.1], [98, 56], [98, 63.9], [97.8, 67.3], [97.1, 70.3], [95.9, 72.7], [94.3, 74.8], [92.3, 76.4], [89.8, 77.5], [86.8, 78.2], [83.4, 78.4], [75.6, 78.4], [67.7, 78.4], [59.9, 78.4], [52.1, 78.4], [47.2, 84.9], [42.3, 91.5], [37.5, 98], [35.4, 88.2], [33.3, 78.4], [25, 78.4], [16.6, 78.4], [13.2, 78.2], [10.2, 77.5], [7.7, 76.4], [5.7, 74.8], [4.1, 72.7], [2.9, 70.3], [2.2, 67.3], [2, 63.9], [2, 56], [2, 48.1], [2, 40.2], [2, 32.3], [2, 24.4], [2, 16.5], [2.2, 13.1], [2.9, 10.1], [4.1, 7.6], [5.7, 5.6], [7.7, 4], [10.2, 2.9], [13.2, 2.2], [16.6, 2]],
    drop: [[50, 2], [53.8, 6.8], [57.6, 11.5], [61.5, 16.1], [65.5, 20.5], [69.4, 25], [73.3, 29.3], [77.2, 33.7], [81, 37.9], [84.6, 42.2], [88, 46.4], [91.1, 50.7], [93.6, 54.9], [95.6, 59.1], [97, 63.2], [97.8, 67.3], [98, 71.2], [97.6, 75.1], [96.5, 78.8], [94.8, 82.4], [92.5, 85.8], [89.5, 88.9], [86.1, 91.5], [82.3, 93.7], [78.2, 95.4], [73.8, 96.7], [69.1, 97.5], [64.4, 98], [59.6, 98], [54.8, 97.7], [50, 96.9], [45.2, 97.7], [40.4, 98], [35.6, 98], [30.9, 97.5], [26.2, 96.7], [21.8, 95.4], [17.7, 93.7], [13.9, 91.5], [10.5, 88.9], [7.5, 85.8], [5.2, 82.4], [3.5, 78.8], [2.4, 75.1], [2, 71.2], [2.2, 67.3], [3, 63.2], [4.4, 59.1], [6.4, 54.9], [8.9, 50.7], [12, 46.4], [15.4, 42.2], [19, 37.9], [22.8, 33.7], [26.7, 29.3], [30.6, 25], [34.5, 20.5], [38.5, 16.1], [42.4, 11.5], [46.2, 6.8], [50, 2]],
    blob: blobPoints(),
    wave: wavePoints(),
    splash: splashPoints()
};
/** 由 POLYGON_POINTS 派生 clip-path，保证渲染与几何数据始终一致 */
export const CLIP_PATHS: Record<string, string> = Object.fromEntries(
    Object.entries(POLYGON_POINTS).map(([type, pts]) => [type, `polygon(${pts.map(([x, y]) => `${x}% ${y}%`).join(', ')})`])
);
export const STROKE_SVG_TYPES: ElementType[] = ['rect', 'circle', 'image', ...(Object.keys(POLYGON_POINTS) as ElementType[])];

/** 轮廓逆光：未绑定时的开口月牙弧光参数（起止角 / 偏心率） */
export const RIM_ARC_DEFAULT = { start: 170, sweep: 200, eccentricity: 0.55 };

export const MAX_CURVE_NODES = 2000;
export const CURVE_NODE_TYPES: CurveNodeType[] = ['smooth', 'cusp'];

export const PRESET_COLORS = ['#4f6bff', '#12b886', '#f79009', '#e5484d', '#9b6bff', '#0ea5e9',
    '#1c2230', '#5a6379', '#8b94a8', '#ffffff', '#f4f6fb', '#e4e7f0',
    '#ffcccb', '#add8e6', '#ffe4a3', '#c8f0d8'];

export interface ShapePreset { type: ElementType; label: string; color: string; w: number; h: number; radius?: number; stroke?: string; }
export const SHAPE_PRESETS: ShapePreset[] = [
    { type: 'rect', label: '矩形', color: '#4f6bff', w: 200, h: 140, radius: 0 },
    { type: 'rect', label: '卡片', color: '#ffffff', w: 220, h: 150, radius: 14, stroke: '#e4e7f0' },
    { type: 'circle', label: '圆形', color: '#12b886', w: 140, h: 140 },
    { type: 'circle', label: '圆环', color: '#0ea5e9', w: 140, h: 140, stroke: '#0ea5e9' },
    { type: 'triangle', label: '三角', color: '#f79009', w: 150, h: 150 },
    { type: 'star', label: '星形', color: '#f7b731', w: 150, h: 150 },
    { type: 'arrow', label: '箭头', color: '#9b6bff', w: 200, h: 100 },
    { type: 'line', label: '分隔线', color: '#8b94a8', w: 280, h: 4 }
];
export const VECTOR_SHAPE_PRESETS: ShapePreset[] = VECTOR_SHAPE_TYPES.map(type => ({
    type,
    label: TYPE_LABELS[type],
    color: ({
        hexagon: '#0ea5e9', pentagon: '#9b6bff', diamond: '#12b886', trapezoid: '#f79009',
        parallelogram: '#4f6bff', cross: '#e5484d', semicircle: '#0ea5e9', heart: '#e5484d',
        cloud: '#add8e6', moon: '#ffe4a3', speech: '#9b6bff', drop: '#0ea5e9'
    } as Record<string, string>)[type] || '#4f6bff',
    w: ({ trapezoid: 180, parallelogram: 190, cross: 140, semicircle: 180, heart: 160, cloud: 210, moon: 140, speech: 170 } as Record<string, number>)[type] || 150,
    h: ({ trapezoid: 120, parallelogram: 120, cross: 140, semicircle: 90, heart: 150, cloud: 140, moon: 140, speech: 150 } as Record<string, number>)[type] || 150,
    stroke: type === 'moon' ? '#e8c56b' : type === 'cloud' ? '#c9d9ec' : undefined
}));
/** 左侧形状二级菜单中的基础形状 */
export const SHAPE_MENU_BASIC: ElementType[] = ['rect', 'circle', 'triangle', 'star'];

export interface TextPreset { label: string; size: number; weight: FontWeight; color: string; }
export const TEXT_PRESETS: TextPreset[] = [
    { label: '大标题', size: 48, weight: 700, color: '#1c2230' },
    { label: '副标题', size: 28, weight: 500, color: '#5a6379' },
    { label: '正文', size: 18, weight: 400, color: '#1c2230' },
    { label: '强调蓝', size: 32, weight: 700, color: '#4f6bff' }
];

// 投影一键预设（enabled 由应用时置 true）；glow 为零偏移发光
export const SHADOW_PRESETS: Record<string, Omit<Shadow, 'enabled'>> = {
    soft: { type: 'drop', color: '#000000', x: 0, y: 12, blur: 24, opacity: 0.35 },
    hard: { type: 'drop', color: '#000000', x: 6, y: 6, blur: 0, opacity: 0.55 },
    long: { type: 'drop', color: '#000000', x: -28, y: 28, blur: 6, opacity: 0.4 },
    neon: { type: 'glow', color: '#3b82f6', x: 0, y: 0, blur: 22, opacity: 0.9 }
};

