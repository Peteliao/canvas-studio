/*
 * 快捷键核心：Photoshop / Illustrator 两套习惯 + 自定义覆盖（纯数据 + 纯计算，无 DOM 依赖）
 * 组合键统一用 e.code 表示，规范显示串形如 'Ctrl+Shift+Z'、'Alt+Z'、'U'、'Ctrl+\''。
 */
export type HotkeyProfile = 'photoshop' | 'illustrator';
export type HotkeyCategory = 'edit' | 'file' | 'object' | 'view' | 'tool' | 'help';

export interface HotkeyCommand {
    id: string;
    label: string;
    category: HotkeyCategory;
    /** Photoshop 习惯默认绑定，多个用 | 分隔，空串表示不绑定 */
    ps: string;
    /** Illustrator 习惯默认绑定，多个用 | 分隔 */
    ai: string;
    /** 锁定键位：仅展示、不拦截（如 Ctrl+V 交给浏览器原生粘贴事件） */
    locked?: boolean;
}

export interface KeyCombo {
    ctrl: boolean;
    alt: boolean;
    shift: boolean;
    code: string;
}

export const HOTKEY_CATEGORY_LABELS: Record<HotkeyCategory, string> = {
    edit: '编辑', file: '文件', object: '对象', view: '视图', tool: '工具', help: '帮助'
};

export const HOTKEY_PROFILE_LABELS: Record<HotkeyProfile, string> = {
    photoshop: 'Photoshop 习惯',
    illustrator: 'Illustrator 习惯'
};

/** 命令清单：两套习惯在副本 / 原位粘贴 / 取消选择 / 矩形 / 颜料桶等关键键上有真实差异 */
export const HOTKEY_COMMANDS: HotkeyCommand[] = [
    // 编辑
    { id: 'undo', label: '撤销', category: 'edit', ps: 'Ctrl+Z', ai: 'Ctrl+Z' },
    { id: 'redo', label: '重做', category: 'edit', ps: 'Ctrl+Shift+Z|Ctrl+Y', ai: 'Ctrl+Shift+Z|Ctrl+Y' },
    { id: 'copy', label: '复制', category: 'edit', ps: 'Ctrl+C', ai: 'Ctrl+C' },
    { id: 'paste', label: '粘贴（原生）', category: 'edit', ps: 'Ctrl+V', ai: 'Ctrl+V', locked: true },
    { id: 'pasteInPlace', label: '原位粘贴', category: 'edit', ps: 'Ctrl+Shift+V', ai: 'Ctrl+F|Ctrl+Shift+V' },
    { id: 'duplicate', label: '创建副本', category: 'edit', ps: 'Ctrl+J', ai: 'Ctrl+D' },
    { id: 'selectAll', label: '全选', category: 'edit', ps: 'Ctrl+A', ai: 'Ctrl+A' },
    { id: 'deselect', label: '取消选择', category: 'edit', ps: 'Ctrl+D', ai: 'Ctrl+Shift+A' },
    { id: 'delete', label: '删除选中 / 辅助线', category: 'edit', ps: 'Delete|Backspace', ai: 'Delete|Backspace' },
    // 文件
    { id: 'save', label: '保存项目', category: 'file', ps: 'Ctrl+S', ai: 'Ctrl+S' },
    { id: 'newProject', label: '新建项目', category: 'file', ps: 'Ctrl+Alt+N', ai: 'Ctrl+Alt+N' },
    { id: 'print', label: '打印', category: 'file', ps: 'Ctrl+P', ai: 'Ctrl+P' },
    // 对象
    { id: 'group', label: '组合', category: 'object', ps: 'Ctrl+G', ai: 'Ctrl+G' },
    { id: 'ungroup', label: '解组', category: 'object', ps: 'Ctrl+Shift+G', ai: 'Ctrl+Shift+G' },
    // 视图
    { id: 'fitToScreen', label: '适应屏幕', category: 'view', ps: 'Ctrl+0|Alt+Z', ai: 'Ctrl+0|Alt+Z' },
    { id: 'toggleGrid', label: '显示网格', category: 'view', ps: "Ctrl+'", ai: "Ctrl+'" },
    // 工具
    { id: 'toolSelect', label: '选择工具', category: 'tool', ps: 'V', ai: 'V' },
    { id: 'toolPan', label: '平移工具', category: 'tool', ps: 'H', ai: 'H' },
    { id: 'toolText', label: '文字工具', category: 'tool', ps: 'T', ai: 'T' },
    { id: 'toolParagraphText', label: '段落文本', category: 'tool', ps: 'Shift+T', ai: 'Shift+T' },
    { id: 'toolPen', label: '钢笔工具', category: 'tool', ps: 'P', ai: 'P' },
    { id: 'toolLine', label: '直线工具', category: 'tool', ps: 'L', ai: 'L' },
    { id: 'toolBucket', label: '颜料桶', category: 'tool', ps: 'G|B', ai: 'K|B' },
    { id: 'toolEyedropper', label: '吸管工具', category: 'tool', ps: 'I', ai: 'I' },
    { id: 'toolTransparency', label: '透明工具', category: 'tool', ps: 'Y', ai: 'Y' },
    { id: 'insertRect', label: '插入矩形', category: 'tool', ps: 'U|R', ai: 'M|R' },
    // 帮助
    { id: 'showShortcuts', label: '快捷键说明', category: 'help', ps: '?', ai: '?' }
];

/** 固定交互键（上下文相关，不参与习惯切换与自定义），在帮助窗口中单独展示 */
export const FIXED_INTERACTION_SHORTCUTS: [string, string][] = [
    ['图层循环选择（跳过隐藏 / 锁定）', 'Tab / Shift+Tab'],
    ['选择工具：Alt+拖动', '复制物件'],
    ['吸管：缩放定位 / 取色', '滚轮缩放后点击'],
    ['标注开关：尺寸 / 边距 / 间距 / 对齐 / 辅助线', '1–5 或 Alt+1–5'],
    ['智能捕捉开关（吸附 / 捕捉点）', '6 或 Alt+6'],
    ['捕捉点：端点 / 中点 / 圆心 / 象限点 / 黄金分割', '靠近时自动吸附'],
    ['锚点移动：角点 / 节点 / 中心 / 黄金分割', 'Ctrl / ⌘ + 拖动锚点'],
    ['钢笔：闭合路径', '点回起点'],
    ['钢笔：结束 / 取消', 'Enter / Esc'],
    ['钢笔：下一段拉直', 'Alt+点击锚点 / 落点'],
    ['颜料桶：连续上色 / 吸色', '按住拖动 / Alt+点击'],
    ['颜料桶：强制改描边', 'Shift + 点击'],
    ['曲线：双击线段 / 节点', '加点 / 删点'],
    ['节点对称吸附', 'Shift 拖拽控制柄'],
    ['方向键移动', '↑ ↓ ← →'],
    ['大步长移动', 'Shift + 方向键'],
    ['等比缩放 / 角度吸附', 'Shift + 拖拽'],
    ['临时平移', '空格 + 拖拽'],
    ['滚轮上下滚动', '以指针为中心放大 / 缩小'],
    ['按住中键拖动', '平移画布'],
    ['鼠标右键', '工具快捷菜单；确认并结束当前命令（钢笔 / 文本 / 样式刷 / 拖动）'],
    ['跳过吸附', 'Alt + 拖拽'],
    ['取消 / 取消选择', 'Esc'],
    ['双击文本', '编辑内容'],
    ['双击图片', '裁剪'],
    ['双击形状 / 闭合路径', '置入图片'],
    ['双击旋转中心', '复位到中心'],
    ['编辑选中文字', 'Enter / F2'],
    ['结束文本编辑', 'Esc / Ctrl+Enter'],
    ['编辑态文字样式', 'Ctrl+B / Ctrl+I / Ctrl+U']
];

const MODIFIER_ALIASES: Record<string, 'ctrl' | 'alt' | 'shift'> = {
    ctrl: 'ctrl', control: 'ctrl', cmd: 'ctrl', command: 'ctrl', '⌘': 'ctrl',
    alt: 'alt', option: 'alt', '⌥': 'alt',
    shift: 'shift', '⇧': 'shift'
};

const SPECIAL_CODES: Record<string, string> = {
    "'": 'Quote', '"': 'Quote', '’': 'Quote',
    '/': 'Slash', '?': 'Slash',
    ';': 'Semicolon', ':': 'Semicolon',
    '[': 'BracketLeft', '{': 'BracketLeft',
    ']': 'BracketRight', '}': 'BracketRight',
    ',': 'Comma', '<': 'Comma',
    '.': 'Period', '>': 'Period',
    '-': 'Minus', '_': 'Minus',
    '=': 'Equal', '+': 'Equal',
    '`': 'Backquote', '~': 'Backquote',
    '\\': 'Backslash', '|': 'Backslash',
    ' ': 'Space', space: 'Space',
    esc: 'Escape', escape: 'Escape',
    del: 'Delete', delete: 'Delete',
    backspace: 'Backspace',
    enter: 'Enter', return: 'Enter',
    tab: 'Tab',
    up: 'ArrowUp', arrowup: 'ArrowUp',
    down: 'ArrowDown', arrowdown: 'ArrowDown',
    left: 'ArrowLeft', arrowleft: 'ArrowLeft',
    right: 'ArrowRight', arrowright: 'ArrowRight',
    home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown'
};

/** 把 e.code 转成规范显示片段（如 KeyZ → Z、Digit0 → 0、Quote → '） */
export function codeLabel(code: string): string {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Numpad\d$/.test(code)) return code.slice(6);
    const rev: Record<string, string> = {
        Quote: "'", Slash: '/', Semicolon: ';', BracketLeft: '[', BracketRight: ']',
        Comma: ',', Period: '.', Minus: '-', Equal: '=', Backquote: '`', Backslash: '\\',
        Space: 'Space', Escape: 'Esc', Delete: 'Delete', Backspace: 'Backspace',
        Enter: 'Enter', Tab: 'Tab', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→'
    };
    return rev[code] || code;
}

/** 把规范片段转回 e.code */
function labelToCode(label: string): string {
    const low = label.toLowerCase();
    if (/^[a-z]$/.test(low)) return 'Key' + low.toUpperCase();
    if (/^\d$/.test(low)) return 'Digit' + low;
    if (SPECIAL_CODES[low]) return SPECIAL_CODES[low];
    if (SPECIAL_CODES[label]) return SPECIAL_CODES[label];
    // 已经是 e.code 形式（F1 / ArrowUp / Delete 等）
    if (/^(F\d{1,2}|Arrow\w+|PageUp|PageDown|Home|End|Enter|Escape|Delete|Backspace|Tab|Space|Quote|Slash|Semicolon|BracketLeft|BracketRight|Comma|Period|Minus|Equal|Backquote|Backslash)$/.test(label)) return label;
    return '';
}

/** 解析组合键字符串为规范 KeyCombo */
export function parseCombo(input: string): KeyCombo | null {
    if (!input) return null;
    const parts = input.split('+').map(s => s.trim()).filter(Boolean);
    if (!parts.length) return null;
    const c: KeyCombo = { ctrl: false, alt: false, shift: false, code: '' };
    for (let i = 0; i < parts.length; i++) {
        const mod = MODIFIER_ALIASES[parts[i].toLowerCase()];
        if (mod && i < parts.length - 1) { c[mod] = true; continue; }
        const code = labelToCode(parts[i]);
        if (!code) return null;
        c.code = code;
        // '?' 自带 Shift（Slash + Shift）
        if (parts[i] === '?') c.shift = true;
    }
    return c.code ? c : null;
}

/** 规范串（如 'Ctrl+Shift+Z'），用于查找表与显示 */
export function formatCombo(c: KeyCombo): string {
    if (!c.ctrl && !c.alt && c.shift && c.code === 'Slash') return '?';
    const out: string[] = [];
    if (c.ctrl) out.push('Ctrl');
    if (c.alt) out.push('Alt');
    if (c.shift) out.push('Shift');
    out.push(codeLabel(c.code));
    return out.join('+');
}

/** 由 KeyboardEvent 生成规范串；纯修饰键按下返回 null */
export function comboFromEvent(e: KeyboardEvent): string | null {
    const code = e.code;
    if (!code || /^(Control|Shift|Alt|Meta|AltGraph)(Left|Right)?$/.test(code)
        || /^(CapsLock|NumLock|ScrollLock|Dead|Process|Unidentified)$/.test(code)) return null;
    return formatCombo({ ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, shift: e.shiftKey, code });
}

/** 事件是否匹配某个命令的任一绑定 */
export function matchesEvent(e: KeyboardEvent, bindings: readonly string[]): boolean {
    const cur = comboFromEvent(e);
    if (!cur) return false;
    return bindings.some(b => formatComboSafe(b) === cur);
}

function formatComboSafe(binding: string): string {
    const c = parseCombo(binding);
    return c ? formatCombo(c) : '';
}

export function defaultBindings(cmd: HotkeyCommand, profile: HotkeyProfile): string[] {
    return (profile === 'photoshop' ? cmd.ps : cmd.ai).split('|').map(s => s.trim()).filter(Boolean);
}

/** 命令当前生效的绑定（自定义覆盖优先；空串表示禁用） */
export function commandBindings(cmd: HotkeyCommand, profile: HotkeyProfile, overrides: Readonly<Record<string, string>>): string[] {
    if (Object.prototype.hasOwnProperty.call(overrides, cmd.id)) {
        const raw = overrides[cmd.id];
        return raw ? raw.split('|').map(s => formatComboSafe(s)).filter(Boolean) : [];
    }
    return defaultBindings(cmd, profile).map(formatComboSafe).filter(Boolean);
}

/** 构建 规范串 → 命令 id 的查找表（锁定命令不参与拦截） */
export function buildHotkeyMap(profile: HotkeyProfile, overrides: Readonly<Record<string, string>>): Map<string, string> {
    const map = new Map<string, string>();
    for (const cmd of HOTKEY_COMMANDS) {
        if (cmd.locked) continue;
        for (const b of commandBindings(cmd, profile, overrides)) {
            // 冲突时后来的命令不覆盖已有命令，保证先定义者优先（列表已按语义排布）
            if (!map.has(b)) map.set(b, cmd.id);
        }
    }
    return map;
}

/** 解析按键事件对应的命令 id */
export function resolveHotkey(e: KeyboardEvent, profile: HotkeyProfile, overrides: Readonly<Record<string, string>>): string | null {
    const cur = comboFromEvent(e);
    if (!cur) return null;
    return buildHotkeyMap(profile, overrides).get(cur) || null;
}

/** 查询某个规范串被哪个命令占用 */
export function findConflict(combo: string, profile: HotkeyProfile, overrides: Readonly<Record<string, string>>, exceptId?: string): HotkeyCommand | null {
    const map = buildHotkeyMap(profile, overrides);
    const id = map.get(combo);
    if (!id || id === exceptId) return null;
    return HOTKEY_COMMANDS.find(c => c.id === id) || null;
}

/**
 * 为命令分配自定义绑定，自动处理冲突（把占用该键的其它命令让出：
 * 若对方还有别的绑定则移除冲突项，否则与当前命令原主键交换）。
 * 返回新的 overrides 与冲突提示文案。
 */
export function assignOverride(
    profile: HotkeyProfile,
    overrides: Readonly<Record<string, string>>,
    commandId: string,
    rawCombo: string
): { overrides: Record<string, string>; conflict: string | null } {
    const parsed = parseCombo(rawCombo);
    if (!parsed) return { overrides: { ...overrides }, conflict: '无效的按键组合' };
    const combo = formatCombo(parsed);
    const next: Record<string, string> = { ...overrides };
    const cmd = HOTKEY_COMMANDS.find(c => c.id === commandId);
    if (!cmd || cmd.locked) return { overrides: next, conflict: '该命令不可自定义' };

    const oldBindings = commandBindings(cmd, profile, overrides);
    const oldPrimary = oldBindings[0] || '';
    let conflictLabel: string | null = null;

    const occupied = findConflict(combo, profile, next, commandId);
    if (occupied) {
        conflictLabel = occupied.label;
        const occBindings = commandBindings(occupied, profile, next);
        const remaining = occBindings.filter(b => b !== combo);
        // 对方还有其它绑定：仅移除冲突项；否则尝试交换为当前命令的原主键
        if (remaining.length) next[occupied.id] = remaining.join('|');
        else if (oldPrimary && oldPrimary !== combo) next[occupied.id] = oldPrimary;
        else next[occupied.id] = '';
    }
    next[commandId] = combo;
    return { overrides: next, conflict: conflictLabel };
}

/** 恢复单个命令为当前习惯的默认绑定 */
export function resetOverride(overrides: Readonly<Record<string, string>>, commandId: string): Record<string, string> {
    const next = { ...overrides };
    delete next[commandId];
    return next;
}

/** 判断当前是否与某套习惯的默认完全一致（用于高亮"已自定义"标记） */
export function isCustomized(commandId: string, overrides: Readonly<Record<string, string>>): boolean {
    return Object.prototype.hasOwnProperty.call(overrides, commandId);
}
