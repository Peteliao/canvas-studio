/* 光照效果库：5 种光型 + 6 组氛围色温。
 * 视觉核心：纯白热核 → 同色相全透明的多色标衰减 + 真实 Gaussian blur（CSS / Canvas / SVG），
 * 全部构建为原生可编辑元素，画布 / PNG / SVG / PDF 与撤销、关联副本、剪切蒙版复用既有链路。 */
import { SVG_NS, RIM_ARC_DEFAULT, TYPES } from './constants';
import type { BlendMode, CanvasElement, ElementType, FillMode, GradientStop, LightKind, LightRole, LightSpec, Point } from './types';
import { state } from './state';
import { clamp, finite, round2, toast, uid } from './utils';
import { buildElement, makeFill, makeShadow, makeStroke } from './model';
import { mixHex } from './style';
import { getAABB } from './geometry';
import { renderAll, syncElement } from './render';
import { setSelection } from './selection';
import { commit, scheduleCommit } from './history';
import { canvasCenterFor } from './view';
import { drawLightRig } from './lightrig';
export { lightBlurPx } from './light-blur';
export { drawLightRig } from './lightrig';

export interface LightMood { key: string; label: string; kelvin: string; core: string; halo: string; }

export const LIGHT_MOODS: LightMood[] = [
    { key: 'sun', label: '暖阳金', kelvin: '3200K', core: '#fff9e6', halo: '#ffb547' },
    { key: 'stage', label: '舞台白', kelvin: '5600K', core: '#ffffff', halo: '#cfe4ff' },
    { key: 'sunset', label: '日落橙', kelvin: '2400K', core: '#ffe8c8', halo: '#ff6b4a' },
    { key: 'cyber', label: '赛博青紫', kelvin: '9000K', core: '#eafbff', halo: '#8b5cf6' },
    { key: 'neon', label: '霓虹洋红', kelvin: '7500K', core: '#ffebfa', halo: '#f43f9e' },
    { key: 'moon', label: '冷月光', kelvin: '10000K', core: '#f2f8ff', halo: '#60a5fa' }
];

const MOOD_MAP: Record<string, LightMood> = Object.fromEntries(LIGHT_MOODS.map(m => [m.key, m]));
export const lightMood = (key: string): LightMood => MOOD_MAP[key] || LIGHT_MOODS[0];

export interface LightPartSpec {
    type: ElementType;
    role: LightRole;
    mode: FillMode;
    angle: number;
    posX: number;
    posY: number;
    w: number;
    h: number;
    dx?: number;
    dy?: number;
    rotation?: number;
    gain?: number;
    /** 光束主轴相对位置的部件（聚光灯 / 体积光） */
    at?: number;
    width?: number;
    height?: number;
    spread?: number;
    lenScale?: number;
    widthScale?: number;
    /** 轮廓逆光：沿物件轮廓描边外扩的发光环（不按百分比裁切内部） */
    rimStroke?: boolean;
    /** 部件形状参数（如光锥梯形顶宽） */
    shape?: Record<string, number>;
}

export interface LightPreset {
    key: LightKind;
    label: string;
    desc: string;
    mood: string;
    intensity: number;
    feather: number;
    spanW: number;
    spanH: number;
    /** 提供画布光源起点 / 照射目标点拖拽手柄 */
    rig?: boolean;
    parts: LightPartSpec[];
}

const ray = (at: number, width: number, height: number, spread: number, gain: number, lenScale = 1, widthScale = 1): LightPartSpec => ({
    type: 'circle', role: 'ray', mode: 'linear', angle: 180, posX: 50, posY: 50,
    w: width, h: height, at, width, height, spread, gain, lenScale, widthScale
});

export const LIGHT_PRESETS: LightPreset[] = [
    {
        key: 'point', label: '点光源', desc: '氛围泛光：纯白热核向同色相全透明平滑衰减，外缘充分模糊',
        mood: 'sun', intensity: 100, feather: 72, spanW: 440, spanH: 440,
        parts: [
            { type: 'circle', role: 'core', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 440, h: 440, gain: 1 },
            { type: 'circle', role: 'coreSharp', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 92, h: 92, gain: 0.9 }
        ]
    },
    {
        key: 'spot', label: '聚光灯', desc: '舞台射灯：单体连续光锥从光源向目标平滑渐淡 + 椭圆灯头，可拖起点与目标点',
        mood: 'stage', intensity: 100, feather: 60, spanW: 360, spanH: 520, rig: true,
        parts: [
            // 单体光锥：梯形（窄顶宽底）+ 纵向线性渐变（顶部高亮 → 尾部全透），连续无断斑
            { type: 'trapezoid', role: 'cone', mode: 'linear', angle: 180, posX: 50, posY: 50,
                w: 360, h: 420, at: 0.5, width: 360, height: 420, gain: 0.95, shape: { top: 16 } },
            { type: 'circle', role: 'lamp', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 48, h: 28, gain: 1 }
        ]
    },
    {
        key: 'rays', label: '体积光', desc: '丁达尔光束：5 条宽窄与透明度错落的斜射光柱，暗隙分明，可拖起点与目标点',
        mood: 'sun', intensity: 100, feather: 46, spanW: 480, spanH: 540, rig: true,
        parts: [
            ray(0.48, 34, 430, -28, 0.32, 0.92, 0.85),
            ray(0.48, 48, 450, -14, 0.58, 1.05, 1),
            ray(0.48, 38, 420, 0, 0.42, 0.95, 0.9),
            ray(0.48, 52, 460, 14, 0.66, 1.08, 1.05),
            ray(0.48, 32, 410, 28, 0.3, 0.88, 0.8)
        ]
    },
    {
        key: 'rim', label: '轮廓逆光', desc: '开口月牙弧光：偏心高亮方向的柔和弧光；若画布已有选中物件，则优先生成绑定轮廓高光',
        mood: 'cyber', intensity: 100, feather: 74, spanW: 380, spanH: 380,
        parts: [
            // 外圈：开口月牙弧光（偏心高亮方向由 arc 遮罩决定：面向背面的窄亮弧）
            { type: 'circle', role: 'rim', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 360, h: 360, gain: 1 },
            // 内圈：跟随外圈偏移，形成内缘高光（浅底模式下降低正面白色遮罩感）
            { type: 'circle', role: 'rimInner', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 300, h: 300, dx: 28, dy: -24, gain: 0.45 }
        ]
    },
    {
        key: 'flare', label: '镜头炫光', desc: '复合光组：极锐白核 + 细长水平拉丝光条 + 柔和次级色散圆斑',
        mood: 'stage', intensity: 100, feather: 68, spanW: 540, spanH: 240,
        parts: [
            { type: 'circle', role: 'halo', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 180, h: 180, gain: 0.34 },
            { type: 'circle', role: 'bokeh', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 78, h: 78, dx: 118, gain: 0.32 },
            { type: 'circle', role: 'bokeh', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 46, h: 46, dx: -112, gain: 0.26 },
            { type: 'circle', role: 'bokeh', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 32, h: 32, dx: 205, gain: 0.2 },
            { type: 'rect', role: 'streak', mode: 'linear', angle: 90, posX: 50, posY: 50,
                w: 520, h: 6, gain: 1.15 },
            { type: 'circle', role: 'coreSharp', mode: 'radial', angle: 90, posX: 50, posY: 50,
                w: 26, h: 26, gain: 1 }
        ]
    }
];

/** 体积光 / 聚光灯的纵向线性衰减：近光源段最亮 → 远端全透（CSS 180deg = 顶→底） */
const BEAM_POS = [0, 12, 28, 48, 68, 86, 100];
const BEAM_ALPHA = [0.95, 0.8, 0.58, 0.36, 0.18, 0.06, 0];
const RADIAL_POS = [0, 10, 24, 42, 62, 82, 100];
const RADIAL_ALPHA = [1, 0.88, 0.64, 0.38, 0.16, 0.04, 0];
/** 轮廓逆光：径向亮环（峰值落在圆形元素可见半径内：渐变 64% ≈ 0.45w，圆边 70.7% ≈ 0.5w） */
const RIM_POS = [0, 34, 46, 56, 64, 74, 86];
const RIM_ALPHA = [0, 0, 0.24, 0.62, 0.86, 0.5, 0];
const STREAK_POS = [0, 22, 40, 50, 60, 78, 100];
const STREAK_ALPHA = [0, 0.06, 0.42, 1, 0.42, 0.06, 0];
const CORE_POS = [0, 22, 52, 78, 100];
const CORE_ALPHA = [1, 0.94, 0.5, 0.12, 0];
/** 内缘高光：边亮心透的环形衰减（避免在目标表面蒙一层白雾） */
const INNER_POS = [0, 42, 56, 66, 74, 82, 92];
const INNER_ALPHA = [0, 0, 0.15, 0.45, 0.75, 0.4, 0];
/** 浅色背景：中心纯白占比更低、色相更饱和，避免白底上「看不见」 */
const LIGHT_CENTER_MIX = 0.56;

/** 多色标同色相衰减：纯白热核 → 氛围色 → 同色相全透明，绝不出现发灰过渡 */
export function lightStops(
    spec: Pick<LightSpec, 'role' | 'intensity' | 'gain' | 'mood' | 'customColor'>,
    mood: LightMood = lightMood(spec.mood),
    bright = false
): GradientStop[] {
    const role = spec.role;
    const baseScale = clamp((finite(spec.intensity, 100) / 100) * finite(spec.gain, 1), 0, 2);
    // 浅底模式：内圈高光整体减淡，避免正面白色遮罩糊成一片
    const scale = baseScale * (bright && role === 'rimInner' ? 0.42 : 1);
    const pos = role === 'rim' ? RIM_POS
        : role === 'streak' ? STREAK_POS
        : role === 'coreSharp' || role === 'lamp' ? CORE_POS
        : role === 'rimInner' ? INNER_POS
        : role === 'cone' || role === 'ray' ? BEAM_POS
        : RADIAL_POS;
    const base = role === 'rim' ? RIM_ALPHA
        : role === 'streak' ? STREAK_ALPHA
        : role === 'coreSharp' || role === 'lamp' ? CORE_ALPHA
        : role === 'rimInner' ? INNER_ALPHA
        : role === 'cone' || role === 'ray' ? BEAM_ALPHA
        : RADIAL_ALPHA;
    // 浅底模式：先把氛围色压深一档（保持色相、提高饱和度），避免淡色光在白底上「隐身」
    const rawHalo = spec.customColor || mood.halo;
    const halo = bright ? shadeHex(rawHalo, 0.82) : rawHalo;
    return pos.map((p, i) => {
        let color: string;
        if (role === 'rim') {
            color = mixHex(halo, '#ffffff', clamp((p - 56) / 40, 0, 0.45));
        } else if (role === 'cone' || role === 'ray') {
            // 纵向：顶部高光 → 中段氛围色 → 尾部同色相全透明；浅底时顶部保留更多色相
            color = bright
                ? mixHex(halo, '#ffffff', clamp(1 - p / 60, 0, 1) * 0.4)
                : mixHex('#ffffff', halo, clamp(p / 92, 0, 1));
        } else if (role === 'streak') {
            color = bright
                ? mixHex(halo, '#ffffff', clamp(Math.abs(p - 50) / 50 - 0.35, 0, 1) * 0.5)
                : mixHex('#ffffff', halo, Math.abs(p - 50) / 50);
        } else {
            // 浅底模式：降低中心纯白占比，提高光晕色相饱和度
            color = bright
                ? mixHex(halo, '#ffffff', clamp(1 - p / 70, 0, 1) * LIGHT_CENTER_MIX)
                : mixHex('#ffffff', halo, clamp(p / 78, 0, 1));
        }
        return { color, pos: p, alpha: round2(clamp(base[i] * scale, 0, 1)) };
    });
}

/** 按比例压深 RGB（保持色相），用于浅色背景提高光照色相饱和度 */
function shadeHex(hex: string, k: number): string {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
    const n = parseInt(hex.slice(1), 16);
    const f = (sh: number): number => Math.round(clamp(((n >> sh) & 255) * k, 0, 255));
    return '#' + ((f(16) << 16) | (f(8) << 8) | f(0)).toString(16).padStart(6, '0');
}

/** 画布背景亮度（0=黑，1=白）：用于浅色背景的光照混合模式适配 */
export function backgroundLuminance(fill = state.model.canvas.background): number {
    const hex = fill.mode === 'solid' ? fill.color : (fill.stops && fill.stops.length ? fill.stops[Math.floor(fill.stops.length / 2)].color : fill.color);
    const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return 1;
    const n = parseInt(m[1], 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 浅色背景上滤色不可见，自动退回带柔和色彩对比的「正常」混合 */
export function lightBlendForBackground(): BlendMode {
    return backgroundLuminance() > 0.62 ? 'normal' : 'screen';
}

/** 浅色背景模式：normal 混合下光晕改用更饱和的色标 */
export function isLightOnBrightBackground(el: CanvasElement): boolean {
    return el.blendMode === 'normal' || backgroundLuminance() > 0.62;
}

/** 按光照参数重算填充、真实高斯模糊与发光，不改动位置与尺寸 */
export function relightElement(el: CanvasElement): void {
    const sp = el.light;
    if (!sp) return;
    const mood = lightMood(sp.mood);
    const bright = isLightOnBrightBackground(el);
    const halo = sp.customColor || mood.halo;
    const stops = lightStops(sp, mood, bright);
    const beam = sp.role === 'cone' || sp.role === 'ray';
    const fromSolid = el.fill.mode === 'solid';
    const mode = fromSolid
        ? (beam || sp.role === 'streak' || sp.role === 'rimInner' ? 'linear' : 'radial')
        : el.fill.mode;
    // 光锥 / 光线：从实色转渐变时纵向对齐（180deg = 顶 → 底，近光源最亮 → 尾部全透）
    const angle = fromSolid && beam ? 180 : el.fill.angle;
    el.fill = makeFill({
        enabled: true, mode, color: halo,
        start: stops[0].color, end: stops[stops.length - 1].color,
        angle, posX: el.fill.posX, posY: el.fill.posY,
        alpha: 1, stops
    });
    el.opacity = 1;
    // 统一关闭冗余阴影：光晕完全由多色标衰减 + 真实高斯模糊实现，避免 CSS/SVG/Canvas 双重滤镜叠加
    el.shadow = makeShadow({ enabled: false, type: 'glow', color: halo, x: 0, y: 0, blur: 0, opacity: 0 });
    // 轮廓逆光：未绑定 → 开口月牙弧光（清掉轮廓外发光描边）；已绑定 → 沿目标轮廓的固定像素外发光描边
    if (sp.kind === 'rim' && sp.role === 'rim') {
        if (sp.bindId) {
            // 绑定外圈：填充环会盖到目标表面，改为「只留外侧描边发光」——填充关闭，光晕由描边 + 高斯模糊产生
            el.fill.enabled = false;
            // 外圈靠描边发光而非填充，强度滑块需同步到整体不透明度才有效
            el.opacity = clamp((sp.intensity / 100) * sp.gain, 0, 1);
            el.stroke = makeStroke({
                color: mixHex(halo, '#ffffff', 0.35),
                width: el.stroke.width > 0 ? el.stroke.width : 6,
                align: 'outside', style: 'solid'
            });
        } else {
            if (el.stroke.width > 0 && el.stroke.align === 'outside') {
                el.stroke = makeStroke({ color: halo, width: 0, style: 'solid', align: 'center' });
            }
        }
    }
    // 未绑定轮廓逆光：外圈与内缘高光共用同一套开口月牙遮罩，避免 rimInner 在开口处留下闭合虚影
    if (sp.kind === 'rim' && !sp.bindId && !sp.arc) sp.arc = { ...RIM_ARC_DEFAULT };
}

/** 色板换色：写入 customColor 并重算光照热核与光晕配色；切换氛围预设时由 updateSelectedLights 清空 */
export function applyLightColor(el: CanvasElement, hex: string): boolean {
    if (!el.light || !/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
    el.light.customColor = hex.toLowerCase();
    const mood = lightMood(el.light.mood);
    const stops = lightStops(el.light, mood, isLightOnBrightBackground(el));
    el.fill.color = hex;
    el.fill.start = stops[0].color;
    el.fill.end = stops[stops.length - 1].color;
    el.fill.stops = stops;
    el.shadow.color = hex;
    if (el.light.kind === 'rim' && el.light.role === 'rim' && el.light.bindId && el.stroke.width > 0) {
        el.stroke.color = mixHex(hex, '#ffffff', 0.35);
    }
    return true;
}

interface PlacedPart { part: LightPartSpec; x: number; y: number; w: number; h: number; rotation: number; clipBound?: boolean; }

/** 绑定轮廓外发光：以目标自身描边外扩（固定像素），不按百分比裁切内部 */
function boundRimStroke(bindBox: { left: number; top: number; w: number; h: number }): number {
    return round2(clamp(Math.min(bindBox.w, bindBox.h) * 0.07, 10, 34));
}

/** 可镜像轮廓的简单形状类型（非线 / 曲线 / 文字 / 图片 / 布尔） */
const RIM_CONTOUR_TYPES = new Set<ElementType>(TYPES.filter(t => t !== 'line' && t !== 'curve' && t !== 'text' && t !== 'image' && t !== 'boolean'));

/** 外圈轮廓与目标同源：复制目标类型 / 形状参数 / 圆角（外扩 pad），确保宽扁或非圆目标的外发光紧贴轮廓而不切入内部 */
function syncRimContour(el: CanvasElement, target: CanvasElement, pad: number): void {
    if (!RIM_CONTOUR_TYPES.has(target.type)) {
        // 图片 / 文字 / 线 / 曲线 / 布尔等无简单轮廓的目标：回退矩形贴合包围盒，避免圆/椭圆把四角切在外面
        el.type = 'rect';
        el.shapeParams = {};
        el.borderRadius = 0;
        return;
    }
    el.type = target.type;
    el.shapeParams = { ...target.shapeParams };
    el.borderRadius = target.type === 'rect' ? round2(target.borderRadius + pad) : 0;
}

/** 解绑后恢复为独立圆形（开口月牙弧光按椭圆遮罩裁切） */
function resetRimContour(el: CanvasElement): void {
    el.type = 'circle';
    el.shapeParams = {};
    el.borderRadius = 0;
}

/** 绑定轮廓逆光外圈：按目标本地盒固定像素外扩定位（保持同一旋转与轴心），并镜像轮廓 */
function fitBoundRimOuter(el: CanvasElement, target: CanvasElement): void {
    const pad = boundRimStroke(getAABB(target));
    el.x = round2(target.x - pad);
    el.y = round2(target.y - pad);
    el.w = round2(target.w + pad * 2);
    el.h = round2(target.h + pad * 2);
    el.rotation = target.rotation;
    el.pivotX = target.pivotX;
    el.pivotY = target.pivotY;
    syncRimContour(el, target, pad);
}

/** 绑定轮廓逆光内圈：与目标同框同旋转同轮廓（剪切到目标内部，内缘高光贴合旋转后的边缘） */
function fitBoundRimInner(el: CanvasElement, target: CanvasElement): void {
    el.x = target.x;
    el.y = target.y;
    el.w = target.w;
    el.h = target.h;
    el.rotation = target.rotation;
    el.pivotX = target.pivotX;
    el.pivotY = target.pivotY;
    syncRimContour(el, target, 0);
}

/** 由光源起点/目标点（或绑定物件包围盒）推导各光组部件几何 */
export function layoutParts(p: LightPreset, origin: Point, target: Point, bindBox?: { left: number; top: number; w: number; h: number }): PlacedPart[] {
    const center = { x: (origin.x + target.x) / 2, y: (origin.y + target.y) / 2 };
    const dx = target.x - origin.x, dy = target.y - origin.y;
    const len = Math.max(60, Math.hypot(dx, dy));
    const scale = clamp(len / 460, 0.4, 1.8);
    const axisDeg = Math.atan2(dy, dx) * 180 / Math.PI + 90; // 元素纵向对齐 origin→target
    return p.parts.map(part => {
        if (p.key === 'spot' || p.key === 'rays') {
            if (part.role === 'lamp') {
                const w = part.w, h = part.h;
                return { part, x: round2(origin.x - w / 2), y: round2(origin.y - h / 2), w, h, rotation: round2(axisDeg) };
            }
            const deg = round2(axisDeg + (part.spread || 0));
            const rad = deg * Math.PI / 180;
            const ux = Math.sin(rad), uy = -Math.cos(rad);
            // 聚光灯：单体光锥顶部贴近光源起点，沿 origin→target 拉长
            const dist = p.key === 'spot' ? len * 0.5 : len * (part.at ?? 0.5) * (part.lenScale ?? 1);
            const cx = origin.x + ux * dist, cy = origin.y + uy * dist;
            const w = round2(Math.max(18, (part.width ?? part.w) * scale * (part.widthScale ?? 1)));
            // 聚光灯光锥严格从灯头延伸到目标点附近（中心在 origin→target 中点，长度取两点距离的 92%）
            const h = p.key === 'spot' && part.role === 'cone'
                ? round2(Math.max(40, len * 0.92))
                : round2(Math.max(40, (part.height ?? part.h) * scale));
            // 渐变亮端在元素本地顶部：旋转需再转 180°，让本地顶部朝向光源起点（顶部亮 → 尾部全透）
            return { part, x: round2(cx - w / 2), y: round2(cy - h / 2), w, h, rotation: round2(deg + 180) };
        }
        if (p.key === 'rim' && bindBox) {
            if (part.role === 'rimInner') {
                // 内缘高光：与目标同框，仅保留边缘内高光（遮罩抑制正面白色）
                const w = Math.max(40, bindBox.w), h = Math.max(40, bindBox.h);
                return { part, x: round2(bindBox.left), y: round2(bindBox.top), w: round2(w), h: round2(h), rotation: 0, clipBound: true };
            }
            // 外圈：以目标描边为基准固定像素外扩
            const pad = boundRimStroke(bindBox);
            const w = Math.max(60, bindBox.w + pad * 2), h = Math.max(60, bindBox.h + pad * 2);
            return { part, x: round2(bindBox.left - pad), y: round2(bindBox.top - pad), w: round2(w), h: round2(h), rotation: 0 };
        }
        const w = part.w, h = part.h;
        return { part, x: round2(center.x + (part.dx || 0) - w / 2), y: round2(center.y + (part.dy || 0) - h / 2),
            w, h, rotation: part.rotation || 0 };
    });
}

export function insertLightPreset(p: LightPreset): void {
    const pos = canvasCenterFor(p.spanW, p.spanH);
    const cx = pos.x + p.spanW / 2, cy = pos.y + p.spanH / 2;
    // 光源起点默认在可视中心上方；聚光灯 / 体积光用 spanH 的 44% 让整条光锥落在可视范围内
    const half = p.key === 'spot' || p.key === 'rays' ? p.spanH * 0.44 : 230;
    const origin: Point = { x: round2(cx), y: round2(cy - half) };
    const target: Point = { x: round2(cx), y: round2(cy + half) };
    const selected = state.selection.length === 1 ? state.model.elements.find(e => e.id === state.selection[0]) : null;
    const bound = p.key === 'rim' && selected && !selected.locked && selected.visible !== false
        ? { el: selected, box: getAABB(selected) } : null;
    const groupId = uid('lg');
    const blend = lightBlendForBackground();
    const bright = blend === 'normal';
    const layout = layoutParts(p, origin, target, bound ? bound.box : undefined);
    const inserted: CanvasElement[] = [];
    layout.forEach((pl, i) => {
        const el = buildElement(pl.part.type, 0, 0);
        el.w = pl.w; el.h = pl.h; el.x = pl.x; el.y = pl.y; el.rotation = pl.rotation;
        el.name = `光照 · ${p.label} ${state.model.elements.length + i + 1}`;
        el.light = {
            kind: p.key, role: pl.part.role, mood: p.mood,
            intensity: p.intensity, feather: p.feather, gain: pl.part.gain ?? 1,
            groupId,
            ...(p.rig ? { origin: { ...origin }, target: { ...target } } : {}),
            ...(bound ? { bindId: bound.el.id } : {})
        };
        el.fill.mode = pl.part.mode;
        el.fill.angle = pl.part.angle;
        el.fill.posX = pl.part.posX;
        el.fill.posY = pl.part.posY;
        if (pl.part.shape) el.shapeParams = { ...pl.part.shape };
        el.blendMode = blend;
        if (bound && pl.clipBound) el.clipId = bound.el.id;
        // 轮廓逆光：开口月牙弧光遮罩 / 内缘高光 / 绑定外发光描边
        if (pl.part.role === 'rim') {
            if (!bound) {
                // 未绑定：开口月牙弧光（背面一侧窄亮弧，非闭口圆环）
                el.light.arc = { ...RIM_ARC_DEFAULT };
            } else {
                // 已绑定：以目标描边外发光（固定像素外扩，不切入物体内部）
                el.stroke = makeStroke({ enabled: true, color: '#ffffff', width: 6, align: 'outside', style: 'solid' });
            }
        } else if (pl.part.role === 'rimInner') {
            // 内缘高光：环形渐淡（边亮心透），无需遮罩即可贴合目标边缘；浅底减淡在 lightStops 中动态处理
        }
        if (bound && pl.part.role === 'rim') fitBoundRimOuter(el, bound.el);
        else if (bound && pl.part.role === 'rimInner') fitBoundRimInner(el, bound.el);
        relightElement(el);
        state.model.elements.push(el);
        inserted.push(el);
    });
    renderAll();
    setSelection(inserted.map(e => e.id));
    commit();
    drawLightRig();
    const bindHint = bound ? `，已绑定到「${bound.el.name}」轮廓` : '';
    toast(`已插入「光照 · ${p.label}」${bindHint}` +
        (bright ? '；画布背景偏亮，已自动采用「正常」混合显示光晕，可在右侧切换滤色/柔光' : '；可在右侧「光照参数」调氛围与羽化'),
        'success');
}

/** 菜单缩略图：按每种光型手工绘制的高辨识度 SVG 预览（真实 feGaussianBlur + 同色相渐变） */
export function lightThumbEl(p: LightPreset): HTMLElement {
    const mood = lightMood(p.mood);
    const halo = mood.halo;
    const core = mood.core;
    const id = p.key;
    const blur = round2(0.8 + p.feather / 100 * 2.2);
    let defs = '', body = '';
    if (p.key === 'point') {
        defs = `<radialGradient id="g_${id}" cx="50%" cy="50%" r="50%">`
            + `<stop offset="0%" stop-color="#fff" stop-opacity="1"/><stop offset="22%" stop-color="${core}" stop-opacity=".85"/>`
            + `<stop offset="55%" stop-color="${halo}" stop-opacity=".35"/><stop offset="100%" stop-color="${halo}" stop-opacity="0"/></radialGradient>`
            + `<filter id="b_${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${round2(blur * 0.9)}"/></filter>`;
        body = `<circle cx="32" cy="22" r="21" fill="url(#g_${id})" filter="url(#b_${id})"/>`
            + `<circle cx="32" cy="22" r="3.2" fill="#fff"/>`;
    } else if (p.key === 'spot') {
        defs = `<linearGradient id="v_${id}" x1="0" y1="0" x2="0" y2="1">`
            + `<stop offset="0%" stop-color="#fff" stop-opacity=".95"/><stop offset="38%" stop-color="${core}" stop-opacity=".6"/>`
            + `<stop offset="100%" stop-color="${halo}" stop-opacity="0"/></linearGradient>`
            + `<linearGradient id="h_${id}" x1="0" y1="0" x2="1" y2="0">`
            + `<stop offset="0%" stop-color="#fff" stop-opacity="0"/><stop offset="50%" stop-color="#fff" stop-opacity="1"/>`
            + `<stop offset="100%" stop-color="#fff" stop-opacity="0"/></linearGradient>`
            + `<mask id="m_${id}"><rect x="0" y="0" width="64" height="44" fill="url(#h_${id})"/></mask>`
            + `<filter id="b_${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${round2(blur * 0.7)}"/></filter>`;
        body = `<g filter="url(#b_${id})" mask="url(#m_${id})">`
            + `<path d="M29.5 5 L34.5 5 L49 42 L15 42 Z" fill="url(#v_${id})"/>`
            + `<ellipse cx="32" cy="6" rx="4.6" ry="2.4" fill="#fff"/></g>`
            + `<ellipse cx="32" cy="5.5" rx="2.6" ry="1.1" fill="#fff"/>`;
    } else if (p.key === 'rays') {
        const spreads = [-28, -14, 0, 14, 28], gains = [0.34, 0.62, 0.44, 0.7, 0.32], ws = [2.2, 2.9, 2.3, 3, 2.1];
        defs = `<linearGradient id="r_${id}" x1="0" y1="0" x2="0" y2="1">`
            + `<stop offset="0%" stop-color="#fff" stop-opacity=".95"/><stop offset="35%" stop-color="${core}" stop-opacity=".6"/>`
            + `<stop offset="100%" stop-color="${halo}" stop-opacity="0"/></linearGradient>`
            + `<filter id="b_${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${round2(blur * 0.32)}"/></filter>`;
        body = `<g filter="url(#b_${id})">` + spreads.map((a, i) =>
            `<ellipse cx="32" cy="22" rx="${ws[i]}" ry="19" fill="url(#r_${id})" opacity="${gains[i]}" transform="rotate(${a} 32 3)"/>`
        ).join('') + `</g><circle cx="32" cy="4.5" r="1.6" fill="#fff" opacity=".85"/>`;
    } else if (p.key === 'rim') {
        defs = `<linearGradient id="rim_${id}" x1="0" y1="0" x2="1" y2="1">`
            + `<stop offset="0%" stop-color="#fff" stop-opacity=".95"/><stop offset="50%" stop-color="${halo}" stop-opacity=".85"/>`
            + `<stop offset="100%" stop-color="${halo}" stop-opacity=".12"/></linearGradient>`
            + `<filter id="b_${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${round2(blur * 1.1)}"/></filter>`;
        body = `<g filter="url(#b_${id})">`
            + `<path d="M14 33 A 19 17 0 1 1 49 15" fill="none" stroke="url(#rim_${id})" stroke-width="8" stroke-linecap="round"/>`
            + `<path d="M17 30 A 16 14 0 0 1 42 11" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".7"/>`
            + `</g>`;
    } else {
        defs = `<linearGradient id="s_${id}" x1="0" y1="0" x2="1" y2="0">`
            + `<stop offset="0%" stop-color="${halo}" stop-opacity="0"/><stop offset="35%" stop-color="${core}" stop-opacity=".35"/>`
            + `<stop offset="50%" stop-color="#fff" stop-opacity="1"/><stop offset="65%" stop-color="${core}" stop-opacity=".35"/>`
            + `<stop offset="100%" stop-color="${halo}" stop-opacity="0"/></linearGradient>`
            + `<radialGradient id="bk_${id}" cx="50%" cy="50%" r="50%">`
            + `<stop offset="0%" stop-color="${core}" stop-opacity=".8"/><stop offset="100%" stop-color="${halo}" stop-opacity="0"/></radialGradient>`
            + `<filter id="b_${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${round2(blur * 0.7)}"/></filter>`;
        body = `<g filter="url(#b_${id})">`
            + `<circle cx="43" cy="22" r="4.6" fill="url(#bk_${id})"/>`
            + `<circle cx="20" cy="22" r="3.2" fill="url(#bk_${id})"/>`
            + `<circle cx="55" cy="22" r="2.1" fill="url(#bk_${id})"/>`
            + `<rect x="2" y="21.1" width="60" height="1.8" fill="url(#s_${id})"/></g>`
            + `<circle cx="32" cy="22" r="1.7" fill="#fff"/>`;
    }
    const wrap = document.createElement('span');
    wrap.className = 'light-thumb-wrap';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 64 44');
    svg.setAttribute('class', 'light-thumb-svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = `<defs>${defs}</defs>${body}`;
    wrap.appendChild(svg);
    return wrap;
}

/** 批量更新选中光照物件的参数（氛围 / 强度 / 羽化 / 混合模式） */
export function updateSelectedLights(patch: Partial<Pick<LightSpec, 'mood' | 'intensity' | 'feather'>> & { blendMode?: BlendMode }, commitNow: boolean): void {
    const els = state.selection.map(id => state.model.elements.find(e => e.id === id)).filter((e): e is CanvasElement => !!e && !!e.light);
    if (!els.length) return;
    els.forEach(el => {
        if (!el.light) return;
        Object.assign(el.light, patch);
        // 切换氛围预设时清空自定义光晕色，回到预设色温
        if (patch.mood) delete el.light.customColor;
        if (patch.blendMode) el.blendMode = patch.blendMode;
        relightElement(el);
        syncElement(el.id);
    });
    if (commitNow) commit(); else scheduleCommit(120);
    drawLightRig();
}

/** 拖拽光源起点或目标点：实时重算整个光组几何 */
export function applyLightRigHandle(el: CanvasElement, handle: 'origin' | 'target', world: Point): void {
    if (!el.light || !el.light.origin || !el.light.target) return;
    const preset = LIGHT_PRESETS.find(p => p.key === el.light!.kind);
    if (!preset) return;
    const origin = { ...el.light.origin }, target = { ...el.light.target };
    if (handle === 'origin') { origin.x = round2(world.x); origin.y = round2(world.y); }
    else { target.x = round2(world.x); target.y = round2(world.y); }
    const groupId = el.light.groupId;
    const members = state.model.elements.filter(e => e.light && (e.id === el.id || (groupId && e.light.groupId === groupId)));
    const layout = layoutParts(preset, origin, target);
    members.forEach((m, i) => {
        if (!m.light) return;
        m.light.origin = { ...origin };
        m.light.target = { ...target };
        const pl = layout[Math.min(i, layout.length - 1)];
        if (!pl) return;
        m.x = pl.x; m.y = pl.y;
        m.w = pl.w; m.h = pl.h; m.rotation = pl.rotation;
        syncElement(m.id);
    });
    drawLightRig();
}

/** 绑定轮廓逆光跟随目标物件移动 / 缩放：实时同步几何与剪切关系，目标消失时自动解绑 */
export function syncBoundRimLights(changedIds?: readonly string[], elements: readonly CanvasElement[] = state.model.elements): void {
    const onActivePage = elements === state.model.elements;
    const rims = elements.filter(e => e.light?.kind === 'rim' && e.light.bindId);
    if (!rims.length) return;
    const preset = LIGHT_PRESETS.find(p => p.key === 'rim')!;
    const ids = new Set(changedIds || elements.map(e => e.id));
    const doneGroups = new Set<string>();
    rims.forEach(rim => {
        // 同一光组的 rim / rimInner 会同时命中 rims，按 groupId 去重避免整组几何重复计算两遍
        const key = rim.light!.groupId || rim.id;
        if (doneGroups.has(key)) return;
        doneGroups.add(key);
        const bindId = rim.light!.bindId!;
        if (!ids.has(bindId)) return;
        const target = elements.find(e => e.id === bindId);
        if (!target) {
            // 被绑定元素已删除：解绑并释放剪切引用，恢复独立月牙弧光（移除附加描边）
            const gid = rim.light!.groupId;
            const members = gid ? elements.filter(m => m.light?.groupId === gid) : [rim];
            members.forEach(m => {
                if (!m.light || m.light.bindId !== bindId) return;
                m.light.bindId = null;
                if (m.clipId === bindId) delete m.clipId;
                if (m.light.kind === 'rim') {
                    if (!m.light.arc) m.light.arc = { ...RIM_ARC_DEFAULT };
                    if (m.light.role === 'rim') {
                        if (m.stroke.width > 0 && m.stroke.align === 'outside') {
                            m.stroke = makeStroke({ color: m.stroke.color, width: 0, style: 'solid', align: 'center' });
                        }
                        m.opacity = 1; // 绑定外圈曾按强度写入不透明度，解绑后恢复
                    }
                    resetRimContour(m);
                }
                if (onActivePage) syncElement(m.id);
            });
            return;
        }
        const layout = layoutParts(preset, { x: 0, y: 0 }, { x: 1, y: 0 }, getAABB(target));
        layout.forEach((pl, i) => {
            const m = rim.light!.groupId
                ? elements.filter(e => e.light?.groupId === rim.light!.groupId)[i]
                : (i === 0 ? rim : undefined);
            if (!m || !m.light) return;
            m.x = pl.x; m.y = pl.y; m.w = pl.w; m.h = pl.h; m.rotation = pl.rotation;
            if (pl.clipBound) m.clipId = bindId;
            if (pl.part.role === 'rim') fitBoundRimOuter(m, target);
            else if (pl.part.role === 'rimInner') fitBoundRimInner(m, target);
            if (onActivePage) syncElement(m.id);
        });
    });
    if (onActivePage) drawLightRig();
}
