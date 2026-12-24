/* 核心数据类型：结构化模型（唯一数据源） */
import type { TextResizeBase } from './text-resize';

export type ElementType = 'rect' | 'circle' | 'triangle' | 'star' | 'arrow' | 'line' | 'curve' | 'text' | 'image' | 'boolean'
    | 'hexagon' | 'pentagon' | 'diamond' | 'trapezoid' | 'parallelogram' | 'cross'
    | 'semicircle' | 'heart' | 'cloud' | 'moon' | 'speech' | 'drop' | 'blob' | 'wave' | 'splash';
export type FillMode = 'solid' | 'linear' | 'radial' | 'conic';
export type LineStyle = 'solid' | 'dashed' | 'dotted' | 'wavy';
export type LineCapStyle = 'none' | 'arrow' | 'arrowSolid' | 'arrowWide' | 'chevronDouble'
    | 'triangle' | 'triangleHollow' | 'bar'
    | 'square' | 'squareHollow' | 'circle' | 'circleHollow' | 'diamond' | 'diamondHollow';
export type LineCapSide = 'start' | 'end';
export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
export type StrokeAlign = 'outside' | 'center' | 'inside';
export type ShadowType = 'drop' | 'glow';
export type TextAlign = 'left' | 'center' | 'right' | 'justify';
export type TextSizeMode = 'fixed' | 'autoH' | 'autoWH';
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'soft-light' | 'overlay' | 'darken' | 'lighten' | 'difference';
export type CurveNodeType = 'smooth' | 'cusp';
export type FontWeight = 100 | 300 | 400 | 500 | 700 | 900;
export type ToolName = 'select' | 'pan' | 'text' | 'paragraphText' | 'pen' | 'bucket' | 'transparency' | 'eyedropper';
export type LightKind = 'point' | 'spot' | 'rays' | 'rim' | 'flare';
export type LightRole = 'core' | 'coreSharp' | 'cone' | 'lamp' | 'ray' | 'rim' | 'rimInner' | 'streak' | 'bokeh' | 'halo' | 'flare';
/** 光照物件参数：多色标衰减 + 真实高斯模糊，复用全部渲染/导出链路 */
export interface LightSpec {
    kind: LightKind;
    role: LightRole;
    mood: string;
    /** 光照强度 0–200（100 = 标准亮度） */
    intensity: number;
    /** 羽化 0–100：映射为真实 Gaussian blur 半径 */
    feather: number;
    /** 光组部件亮度倍率（主次层次） */
    gain: number;
    /** 同一光组共享的 id，便于整体拖拽与参数联动 */
    groupId?: string | null;
    /** 聚光灯 / 体积光的光源起点与照射目标点（世界坐标） */
    origin?: Point | null;
    target?: Point | null;
    /** 轮廓逆光绑定的目标物件 id */
    bindId?: string | null;
    /** 色板 / 取色器自定义光晕色；优先于 mood.halo，切换氛围预设时清空 */
    customColor?: string | null;
    /** 轮廓逆光：开口月牙弧光的起止角（deg，顺时针，0° 指向右侧）与偏心率（0 = 同心圆环，越大越偏心） */
    arc?: { start: number; sweep: number; eccentricity: number } | null;
}
export type TabName = 'design' | 'layers' | 'assets' | 'projects';
export type BucketSlot = 'fill' | 'stroke';
export type HandleSide = 'in' | 'out';

export interface Point { x: number; y: number; }
export interface Box { left: number; top: number; right: number; bottom: number; w: number; h: number; }
export interface AABB extends Box { cx: number; cy: number; }

export interface GradientStop { color: string; pos: number; alpha?: number; }
export interface Fill {
    enabled: boolean;
    mode: FillMode;
    color: string;
    start: string;
    end: string;
    /** 渐变全部色标（含首尾），位置 0–100 */
    stops: GradientStop[];
    angle: number;
    posX: number;
    posY: number;
    alpha: number;
    /** 组合整体渐变的原始组级色标；成员 stops 为映射后的本地色标 */
    groupStops?: GradientStop[];
}
/** 透明渐变：沿导线从 start 位置的不透明过渡到 end 位置的透明，step 为导线刻度间隔 */
export interface TransparencyGradient {
    mode: 'linear' | 'radial';
    start: number;
    end: number;
    step: number;
    angle: number;
    posX: number;
    posY: number;
    /** 起点不透明度（0–1，默认 1；旧存档缺省按 1 处理） */
    startAlpha?: number;
    /** 终点不透明度（0–1，默认 0；旧存档缺省按 0 处理） */
    endAlpha?: number;
}
export interface StrokeGradient {
    mode: Exclude<FillMode, 'solid'>;
    stops: GradientStop[];
    angle: number;
    posX: number;
    posY: number;
}
export interface Stroke { color: string; width: number; style: StrokeStyle; align: StrokeAlign; gradient: StrokeGradient | null; }
export interface Shadow { enabled: boolean; type: ShadowType; color: string; x: number; y: number; blur: number; opacity: number; }
export interface TextRun { text: string; bold: boolean; italic: boolean; underline: boolean; color: string; }
export interface TextStyle {
    runs: TextRun[];
    fontSize: number;
    fontFamily: string;
    fontWeight: FontWeight;
    lineHeight: number;
    /** 行间距（px）：每行之间额外增加的间距，与倍数行高叠加 */
    lineSpacing: number;
    letterSpacing: number;
    /** 段落间距（px），作用于每个段落之后 */
    paraSpacing: number;
    /** 段落首行缩进（px） */
    indent: number;
    align: TextAlign;
    sizeMode: TextSizeMode;
}
export interface LineSpec {
    style: LineStyle;
    width: number;
    color: string;
    wavyAmp: number;
    dash: StrokeStyle;
    /** 起点 / 终点装饰样式，none = 无装饰 */
    startCap: LineCapStyle;
    endCap: LineCapStyle;
}
/** 贝塞尔节点：锚点 + 入/出控制柄（元素宽高的比例坐标） */
export interface CurveNode {
    x: number; y: number;
    ix: number; iy: number;
    ox: number; oy: number;
    t: CurveNodeType;
    /** Corner radius as a fraction of the element's shorter side; zero keeps a sharp corner. */
    radius?: number;
    /** Corner treatment used when radius is greater than zero. */
    cornerMode?: 'fillet' | 'scallop' | 'chamfer';
}
export interface Curve { nodes: CurveNode[]; closed: boolean; filled: boolean; strokeOn: boolean; subpaths?: { nodes: CurveNode[] }[]; }
export interface CropRect { x: number; y: number; w: number; h: number; }
/** 图片填充方式：fill = 拉伸铺满（默认），contain = 完整显示，cover = 裁切铺满 */
export type ImageFit = 'fill' | 'contain' | 'cover';
export interface ImageRef { assetId: string; originalAssetId: string; crop: CropRect | null; fit?: ImageFit; }

/** 导出排版：行模型（编辑器自动尺寸与 PNG/SVG 导出共用） */
export interface TextToken { run: TextRun; text: string; w: number; }
export type TextLine = TextToken[] & { forcedEnd?: boolean; paraStart?: boolean };

export interface CanvasElement {
    id: string;
    type: ElementType;
    x: number; y: number; w: number; h: number;
    rotation: number;
    skewX: number; skewY: number;
    /** 内容镜像（围绕元素框中心），选框与手柄保持原方向 */
    flipX: boolean;
    flipY: boolean;
    pivotX: number; pivotY: number;
    zIndex: number;
    locked: boolean;
    exportVisible: boolean;
    opacity: number;
    borderRadius: number;
    shapeParams: Record<string, number>;
    fill: Fill;
    text: TextStyle | null;
    line: LineSpec | null;
    curve: Curve | null;
    image: ImageRef | null;
    /** SVG 保留矢量源，填充与描边应用到实际路径 */
    svgEditable?: boolean;
    maskAssetId: string | null;
    name: string;
    visible: boolean;
    groupId: string | null;
    /** 关联副本组：同组物件的填充、描边、粗细与尺寸保持同步；null = 未关联 */
    linkId: string | null;
    stroke: Stroke;
    shadow: Shadow;
    blendMode: BlendMode;
    /** 透明特效标记：高光混白比例（0–1），换色时据此重算渐变；null = 普通元素 */
    effectTint: number | null;
    /** 光照效果参数；null / 缺省 = 普通元素 */
    light?: LightSpec | null;
    /** 透明渐变导线；null / 缺省 = 未启用 */
    transparency?: TransparencyGradient | null;
    componentId: string | null;
    componentInstanceId: string | null;
    componentSourceId: string | null;
    /** 老版本文本已升级但保留原始版式，用户主动编辑前不再自动缩框 */
    legacyTextLayoutPreserved?: boolean;
    /** 剪切蒙版：引用作为蒙版轮廓的物件 id；null / 缺省 = 无剪切 */
    clipId?: string | null;
}

export interface ComponentDefinition {
    id: string;
    name: string;
    elements: CanvasElement[];
}

export interface Guide { id: string; angle: number; x: number; y: number; }
export interface CanvasConfig { w: number; h: number; background: Fill; lockedRatio: boolean; }
export interface Model {
    version: number;
    name: string;
    canvas: CanvasConfig;
    elements: CanvasElement[];
    guides: Guide[];
    components?: ComponentDefinition[];
    assets?: Record<string, string>;
    pages?: DocumentPage[];
    activePageId?: string;
}
export interface DocumentPage { id: string; name: string; canvas: CanvasConfig; elements: CanvasElement[]; guides: Guide[]; }

export interface Settings {
    theme: 'light' | 'dark';
    contrast: string;
    snap: boolean;
    grid: boolean;
    rulers: boolean;
    guides: boolean;
    guideLines: boolean;
    measureSize: boolean;
    measureCanvas: boolean;
    measureGap: boolean;
    measureAlign: boolean;
    measureGuide: boolean;
    gridSize: number;
    alignBase: 'selection' | 'canvas';
    inspectorVisible: boolean;
    inspectorFolded: boolean;
    activeTab: TabName;
    recentColors: string[];
    palette: string[];
    projectId: string | null;
    projectName: string;
    bucketFillColor: string;
    bucketStrokeColor: string;
}

/* -------------------- 交互状态 -------------------- */
export interface DragItem { id: string; x: number; y: number; }
export interface ResizeItem {
    id: string; x: number; y: number; w: number; h: number;
    /** 文字元素：缩放开始时的字号度量基准，拖角点按比例还原 */
    text?: TextResizeBase;
}
export interface RotateItem extends ResizeItem { rotation: number; pivotX: number; pivotY: number; }
export interface SkewItem extends ResizeItem { rotation: number; pivotX: number; pivotY: number; skewX: number; skewY: number; }
export interface MirrorItem { id: string; x: number; y: number; rotation: number; skewX: number; skewY: number; flipX: boolean; flipY: boolean; }
export interface SnapLine { vertical: boolean; at: number; }
export type SnapPointKind = 'endpoint' | 'center' | 'golden' | 'quadrant' | 'midpoint' | 'node' | 'canvas';
export interface SnapPoint { x: number; y: number; kind: SnapPointKind; label: string; elementId?: string; }
export interface CurveNodeSelection { id: string; i: number; indices?: number[]; }

export type Interaction =
    | { kind: 'pan'; lastX: number; lastY: number }
    | { kind: 'drag'; startX: number; startY: number; items: DragItem[]; startBox?: AABB | null; anchor?: SnapPoint; pendingNodeClick?: { id: string; i: number }; secondClick?: boolean }
    | { kind: 'resize'; dir: string; startX: number; startY: number; box: AABB; items: ResizeItem[] }
    | { kind: 'rotate'; box: AABB; center: Point; single: boolean; startAngle: number; items: RotateItem[] }
    | { kind: 'skew'; dir: 'n' | 's' | 'e' | 'w'; startX: number; startY: number; box: AABB; items: SkewItem[] }
    | { kind: 'pivot'; id: string; w: number; h: number; x: number; y: number; fx: number; fy: number; rotation: number }
    | { kind: 'box'; start: Point; current: Point; additive: boolean; subtractive: boolean; initial: string[] }
    | { kind: 'textcreate'; start: Point; current: Point; paragraph?: boolean }
    | { kind: 'guidemove'; id: string; start: Point; ox: number; oy: number; deleteHint: boolean }
    | { kind: 'bucketpaint'; painted: Set<string> }
    | { kind: 'pendrag'; i: number; sx: number; sy: number }
    | { kind: 'mirroraxis'; start: Point; current: Point; active: boolean; copy: boolean; snap: SnapPoint | null; items: MirrorItem[] }
    | { kind: 'cnode'; id: string; i: number; start: Point; ox: number; oy: number; nodes?: { i: number; ox: number; oy: number }[] }
    | { kind: 'cctrl'; id: string; i: number; h: HandleSide }
    | { kind: 'transparencydrag'; id: string; start: Point; current: Point; hadTransparency?: boolean; active?: boolean }
    | { kind: 'transparencyguide'; id: string; handle: 'start' | 'end' | 'angle' | 'step' | 'center' | 'radius'; start: Point }
    | { kind: 'lightrig'; id: string; handle: 'origin' | 'target' }
    | { kind: 'crop'; mode: 'move' | 'resize'; dir: string | null; startX: number; startY: number; rect: CropRect };

/** 钢笔草稿：节点为世界坐标 */
export interface PenDraft {
    nodes: CurveNode[];
    cursor: Point;
    closed: boolean;
    lastDown: { x: number; y: number; t: number } | null;
}

export interface CropState {
    elId: string;
    assetId: string | null;
    ratio: number;
    imgLeft: number; imgTop: number; imgW: number; imgH: number;
    naturalW: number; naturalH: number;
    rect: CropRect;
    pendingImage: ImageRef | null;
}

export interface PinchState { dist: number; zoom: number; cx: number; cy: number; panX: number; panY: number; }

export interface AppState {
    model: Model;
    assets: Record<string, string>;
    selection: string[];
    guideSel: string | null;
    zoom: number;
    pan: Point;
    clipboard: CanvasElement[];
    elBgMode: FillMode;
    geoRatioLocked: boolean;
    geoRatio: number;
    canvasRatioLocked: boolean;
    canvasRatio: number;
    moveStep: number;
    isTextEditing: boolean;
    editingId: string | null;
    layerPick: { type: 'under' | 'above'; id: string } | null;
    spaceDown: boolean;
    interaction: Interaction | null;
    boxCache: { id: string; a: AABB }[] | null;
    hiddenAssetsDirty: Set<string>;
    tool: ToolName;
    bucketSlot: BucketSlot;
    /** 二次点击选中物件后的旋转 / 倾斜变换模式 */
    transformMode: boolean;
    nodeSel: CurveNodeSelection | null;
    pen: PenDraft | null;
    settings: Settings;
    projectId: string | null;
    projectName: string;
    activeTab: TabName;
    alignBase: 'selection' | 'canvas';
    isolating: boolean;
    /** 预览模式：只显示导出内容，隐藏所有编辑辅助视觉 */
    preview: boolean;
    stylePickSource: string | null;
    /** 沿轴镜像待命：下一次在画布上拖拽用于画出镜像轴 */
    mirrorPending: boolean;
    /** 镜像时保留原件：完成后生成镜像副本，不移动原物件 */
    mirrorCopy: boolean;
    snapLines: SnapLine[];
    touchPoints: Map<number, Point>;
    pinch: PinchState | null;
    clipboardSerial: string;
    guideTipShown?: boolean;
}

/* 渲染层在 DOM 节点上挂载的临时状态 */
declare global {
    interface HTMLElement {
        _peekTimer?: number;
        _hidePeekLater?: () => void;
    }
    interface CanvasRenderingContext2D {
        __exportScale?: number;
    }
}
