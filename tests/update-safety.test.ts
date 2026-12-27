import { describe, expect, it } from 'vitest';
import { canApplyUpdate } from '../src/update-core';
import { isBusy, runBusy } from '../src/busy';

const idleInput = {
    isTextEditing: false, hasInteraction: false, hasPen: false,
    mirrorPending: false, busy: false, modalOpen: false
};

describe('手动更新前的安全空闲判定（ISS-04）', () => {
    it('真正空闲时允许执行用户点击的更新', () => {
        expect(canApplyUpdate(idleInput)).toBe(true);
    });

    it('打开弹窗、文本编辑或交互进行中均不允许刷新', () => {
        expect(canApplyUpdate({ ...idleInput, modalOpen: true })).toBe(false);
        expect(canApplyUpdate({ ...idleInput, isTextEditing: true })).toBe(false);
        expect(canApplyUpdate({ ...idleInput, hasInteraction: true })).toBe(false);
        expect(canApplyUpdate({ ...idleInput, hasPen: true })).toBe(false);
        expect(canApplyUpdate({ ...idleInput, mirrorPending: true })).toBe(false);
    });

    it('异步任务忙状态会阻止刷新，结束后恢复', async () => {
        expect(isBusy()).toBe(false);
        await runBusy(async () => {
            expect(isBusy()).toBe(true);
            expect(canApplyUpdate({ ...idleInput, busy: isBusy() })).toBe(false);
        });
        expect(isBusy()).toBe(false);
        expect(canApplyUpdate({ ...idleInput, busy: isBusy() })).toBe(true);
    });
});
