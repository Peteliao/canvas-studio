/* 测试用轻量 DOM：不依赖 jsdom，覆盖检查器常用的属性、类名、子节点与事件接口 */

type Listener = (event: Record<string, unknown>) => void;

export class FakeElement {
    id: string;
    tagName: string;
    type = '';
    value = '';
    textContent = '';
    checked = false;
    disabled = false;
    hidden = false;
    private _className = '';
    title = '';
    dataset: Record<string, string> = {};
    style: Record<string, string> = {};
    children: FakeElement[] = [];
    options: FakeElement[] = [];
    parent: FakeElement | null = null;
    private attrs = new Map<string, string>();
    private classes = new Set<string>();
    private listeners = new Map<string, Listener[]>();
    private html = '';
    private cachedQueries = new Map<string, FakeElement>();

    readonly classList = {
        add: (...names: string[]): void => { names.forEach(n => this.classes.add(n)); },
        remove: (...names: string[]): void => { names.forEach(n => this.classes.delete(n)); },
        contains: (name: string): boolean => this.classes.has(name),
        toggle: (name: string, force?: boolean): boolean => {
            const next = force === undefined ? !this.classes.has(name) : force;
            if (next) this.classes.add(name); else this.classes.delete(name);
            return next;
        }
    };

    constructor(id = '', tagName = 'div') {
        this.id = id;
        this.tagName = tagName.toUpperCase();
    }

    get className(): string { return this._className; }
    set className(value: string) {
        this._className = String(value);
        this.classes.clear();
        String(value).split(/\s+/).filter(Boolean).forEach(c => this.classes.add(c));
    }

    get innerHTML(): string { return this.html; }
    set innerHTML(value: string) {
        this.html = value;
        this.children = [];
        this.options = [];
    }

    get childElementCount(): number { return this.children.length; }
    get firstElementChild(): FakeElement | null { return this.children[0] || null; }

    appendChild<T extends FakeElement>(child: T): T {
        child.parent = this;
        this.children.push(child);
        if (this.tagName === 'SELECT' && child.tagName === 'OPTION') this.options.push(child);
        return child;
    }

    insertBefore<T extends FakeElement>(child: T, ref: FakeElement | null): T {
        if (ref && ref.parent !== this) throw new Error("NotFoundError: Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.");
        if (child.parent) child.remove();
        child.parent = this;
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx < 0) this.children.push(child);
        else this.children.splice(idx, 0, child);
        return child;
    }

    append(...nodes: FakeElement[]): void {
        nodes.forEach(node => this.appendChild(node));
    }

    replaceChildren(...nodes: FakeElement[]): void {
        this.children.forEach(c => { c.parent = null; });
        this.children = [];
        this.options = [];
        nodes.forEach(node => this.appendChild(node));
    }

    remove(): void {
        if (!this.parent) return;
        this.parent.children = this.parent.children.filter(c => c !== this);
        this.parent.options = this.parent.options.filter(c => c !== this);
        this.parent = null;
    }

    setAttribute(name: string, value: string): void {
        this.attrs.set(name, String(value));
        if (name === 'type') this.type = String(value);
        if (name === 'class') {
            this.className = String(value);
            String(value).split(/\s+/).filter(Boolean).forEach(c => this.classes.add(c));
        }
    }
    setAttributeNS(_ns: string, name: string, value: string): void { this.setAttribute(name, value); }
    getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
    removeAttribute(name: string): void { this.attrs.delete(name); }

    addEventListener(type: string, fn: Listener): void {
        const list = this.listeners.get(type) || [];
        list.push(fn);
        this.listeners.set(type, list);
    }

    emit(type: string, extra: Record<string, unknown> = {}): void {
        const event = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...extra };
        (this.listeners.get(type) || []).forEach(fn => fn(event));
    }

    contains(node: unknown): boolean {
        if (!(node instanceof FakeElement)) return false;
        for (let p: FakeElement | null = node; p; p = p.parent) if (p === this) return true;
        return false;
    }

    closest(selector: string): FakeElement | null {
        for (let p: FakeElement | null = this; p; p = p.parent) if (matches(p, selector)) return p;
        return null;
    }

    querySelector(selector: string): FakeElement | null {
        return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector: string): FakeElement[] {
        if (selector === '.empty-title' || selector === '.empty-desc') {
            let node = this.cachedQueries.get(selector);
            if (!node) { node = new FakeElement('', 'div'); this.cachedQueries.set(selector, node); }
            return [node];
        }
        const out: FakeElement[] = [];
        const scoped = selector.startsWith(':scope > ');
        const sel = scoped ? selector.slice(':scope > '.length) : selector;
        if (scoped) {
            this.children.forEach(c => { if (matches(c, sel)) out.push(c); });
            return out;
        }
        const visit = (node: FakeElement): void => {
            node.children.forEach(c => {
                if (matches(c, sel)) out.push(c);
                visit(c);
            });
        };
        visit(this);
        return out;
    }

    getContext(): unknown {
        return { canvas: this, fillRect() {}, clearRect() {}, drawImage() {}, beginPath() {}, fill() {}, stroke() {} };
    }

    blur(): void { blurFakeElement(this); }
    focus(): void { focusFakeElement(this); }
    getBoundingClientRect(): DOMRect {
        return { left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    }
}

function matches(el: FakeElement, selector: string): boolean {
    const compound = /^(\w+)?((?:\.[\w-]+)+)$/.exec(selector);
    if (compound) {
        if (compound[1] && el.tagName !== compound[1].toUpperCase()) return false;
        return compound[2].split('.').filter(Boolean).every(c => el.classList.contains(c));
    }
    if (selector.startsWith('.')) return el.classList.contains(selector.slice(1));
    if (selector.startsWith('#')) return el.id === selector.slice(1);
    const tagAttr = /^(\w+)?\[([^\]=]+)(?:="([^"]*)")?\]$/.exec(selector);
    if (tagAttr) {
        if (tagAttr[1] && el.tagName !== tagAttr[1].toUpperCase()) return false;
        const val = el.getAttribute(tagAttr[2]) ?? (el.dataset[camelCase(tagAttr[2].replace(/^data-/, ''))] ?? undefined);
        if (val === undefined) return false;
        return tagAttr[3] === undefined || String(val) === tagAttr[3];
    }
    return el.tagName === selector.toUpperCase();
}
function camelCase(s: string): string { return s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()); }

let activeElement: FakeElement | null = null;
export function focusFakeElement(el: FakeElement): void { activeElement = el; }
export function blurFakeElement(el?: FakeElement): void {
    if (!el || activeElement === el) activeElement = null;
}

const elements = new Map<string, FakeElement>();
export function resetFakeDom(ids: readonly string[]): Map<string, FakeElement> {
    elements.clear();
    activeElement = null;
    ids.forEach(id => elements.set(id, new FakeElement(id, defaultTag(id))));
    const font = elements.get('fontFamilyInput');
    if (font) {
        ['sans-serif|400', 'serif|400', 'mono|700'].forEach(v => {
            const o = new FakeElement('', 'option'); o.value = v; o.textContent = v; font.appendChild(o);
        });
    }
    return elements;
}

export function fakeEl<T extends FakeElement = FakeElement>(id: string): T {
    const el = elements.get(id);
    if (!el) throw new Error('测试 DOM 缺少 #' + id);
    return el as T;
}
export function addFakeElement(id: string, tag = 'div'): FakeElement {
    const el = new FakeElement(id, tag);
    elements.set(id, el);
    return el;
}
export function installFakeDom(): void {
    const doc = {
        get activeElement(): FakeElement | null { return activeElement; },
        set activeElement(el: FakeElement | null) { activeElement = el; },
        getElementById: (id: string): FakeElement | null => elements.get(id) || null,
        createElement: (tag: string): FakeElement => new FakeElement('', tag),
        createElementNS: (_ns: string, tag: string): FakeElement => new FakeElement('', tag),
        addEventListener: () => {},
        removeEventListener: () => {},
        querySelector: (selector: string): FakeElement | null => {
            for (const el of elements.values()) if (matches(el, selector)) return el;
            return null;
        },
        querySelectorAll: (selector: string): FakeElement[] => {
            const out: FakeElement[] = [];
            elements.forEach(el => { if (matches(el, selector)) out.push(el); el.querySelectorAll(selector).forEach(n => out.push(n)); });
            return out;
        }
    };
    (globalThis as unknown as { document: unknown }).document = doc;
    (globalThis as unknown as { window: unknown }).window = globalThis;
    (globalThis as unknown as { addEventListener: unknown }).addEventListener = () => {};
    (globalThis as unknown as { getComputedStyle: unknown }).getComputedStyle = () => ({ backgroundColor: '#ffffff' });
}

function defaultTag(id: string): string {
    if (/Input$|Range$|Color$|Hex$|Angle$|PosX$|PosY$|Alpha$|X$|Y$|W$|H$|R$/.test(id)) return 'input';
    if (/Select|Type$|Mode$|Style$|PaintMode$|Family/.test(id)) return 'select';
    if (/Btn|Button/.test(id) || id.startsWith('btn')) return 'button';
    return 'div';
}
