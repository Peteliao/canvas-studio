/* 手动触发更新的安全判定：纯函数，零 DOM 依赖 */

export interface UpdateApplyInput {
    isTextEditing: boolean;
    hasInteraction: boolean;
    hasPen: boolean;
    mirrorPending: boolean;
    busy: boolean;
    modalOpen: boolean;
}

/** 用户点击「立即更新」后仍需确认没有进行中的文本编辑、拖拽、弹窗或异步任务 */
export function canApplyUpdate(input: UpdateApplyInput): boolean {
    return !input.isTextEditing && !input.hasInteraction && !input.hasPen && !input.mirrorPending
        && !input.busy && !input.modalOpen;
}
