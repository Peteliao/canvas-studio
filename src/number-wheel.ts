/* 数值控件滚轮微调：统一覆盖检查器与弹窗中的数字框及滑块，Shift ×10、Alt ×0.1 */

export function wheelStepValue(input: Pick<HTMLInputElement, 'value' | 'step' | 'min' | 'max' | 'disabled' | 'readOnly'>,
    deltaY: number, shiftKey = false, altKey = false): number | null {
    if (input.disabled || input.readOnly || !deltaY) return null;
    const current = Number(input.value);
    const base = Number.isFinite(current) ? current : 0;
    const step = Number(input.step);
    const unit = Number.isFinite(step) && step > 0 ? step : 1;
    const min = input.min !== '' && Number.isFinite(Number(input.min)) ? Number(input.min) : -Infinity;
    const max = input.max !== '' && Number.isFinite(Number(input.max)) ? Number(input.max) : Infinity;
    const mult = shiftKey ? 10 : altKey ? 0.1 : 1;
    const decimals = Math.max(
        (String(unit).split('.')[1] || '').length,
        (String(base).split('.')[1] || '').length
    );
    const next = Math.min(max, Math.max(min, base + (deltaY < 0 ? 1 : -1) * unit * mult));
    return Number(next.toFixed(Math.min(6, decimals + 1)));
}

export function initNumberWheel(): void {
    document.addEventListener('wheel', e => {
        const target = e.target as HTMLElement | null;
        if (!target || target.tagName !== 'INPUT') return;
        const input = target as HTMLInputElement;
        if (input.type !== 'number' && input.type !== 'range') return;
        const next = wheelStepValue(input, e.deltaY, e.shiftKey, e.altKey);
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        input.value = String(next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }, { passive: false });
}
