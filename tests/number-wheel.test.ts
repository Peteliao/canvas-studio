import { describe, expect, it } from 'vitest';
import { wheelStepValue } from '../src/number-wheel';

const input = (value: string, step = '1', min = '', max = ''): Pick<HTMLInputElement, 'value' | 'step' | 'min' | 'max' | 'disabled' | 'readOnly'> =>
    ({ value, step, min, max, disabled: false, readOnly: false });

describe('数值控件滚轮微调', () => {
    it('按 step 增减并限制在 min/max 区间', () => {
        expect(wheelStepValue(input('24'), -100)).toBe(25);
        expect(wheelStepValue(input('24'), 100)).toBe(23);
        expect(wheelStepValue(input('99', '1', '0', '100'), -100)).toBe(100);
        expect(wheelStepValue(input('0', '1', '0', '100'), 100)).toBe(0);
    });

    it('支持小数步长与 Shift/Alt 倍率且不产生浮点误差', () => {
        expect(wheelStepValue(input('1.2', '0.1'), -100)).toBe(1.3);
        expect(wheelStepValue(input('1.2', '0.1'), -100, false, true)).toBe(1.21);
        expect(wheelStepValue(input('12', '1'), -100, true)).toBe(22);
        expect(wheelStepValue(input('12', '0.1', '0', '100'), -100, false, true)).toBe(12.01);
    });

    it('禁用或只读控件不响应', () => {
        expect(wheelStepValue({ ...input('10'), disabled: true }, -100)).toBeNull();
        expect(wheelStepValue({ ...input('10'), readOnly: true }, -100)).toBeNull();
    });
});
