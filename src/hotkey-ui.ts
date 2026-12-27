/* 快捷键工作台：习惯切换、分类展示、键位点击录制、冲突处理与恢复默认 */
import { state } from './state';
import { $, appConfirm, toast } from './utils';
import { saveSettings } from './db';
import {
    HOTKEY_COMMANDS, HOTKEY_CATEGORY_LABELS, HOTKEY_PROFILE_LABELS,
    FIXED_INTERACTION_SHORTCUTS, commandBindings, comboFromEvent, findConflict,
    assignOverride, resetOverride, isCustomized
} from './hotkey-core';
import type { HotkeyProfile, HotkeyCategory } from './hotkey-core';

let recordingId: string | null = null;
let captureBound = false;

const CATEGORY_ORDER: HotkeyCategory[] = ['edit', 'file', 'object', 'view', 'tool', 'help'];

function profile(): HotkeyProfile { return state.settings.hotkeyProfile; }
function overrides(): Record<string, string> { return state.settings.hotkeyOverrides; }

export function showShortcuts(): void {
    cancelRecording();
    renderShortcuts();
    $('shortcutsModal').style.display = 'flex';
}

export function renderShortcuts(): void {
    renderProfileBar();
    renderCommands();
    renderFixed();
    updateStatus();
}

function renderProfileBar(): void {
    const bar = $('hkProfileBar');
    bar.textContent = '';
    (['photoshop', 'illustrator'] as const).forEach(p => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tpl-tab' + (profile() === p ? ' active' : '');
        b.dataset.act = 'hkSetProfile';
        b.dataset.arg = p;
        b.textContent = HOTKEY_PROFILE_LABELS[p];
        bar.appendChild(b);
    });
}

function renderCommands(): void {
    const host = $('shortcutGrid');
    host.textContent = '';
    CATEGORY_ORDER.forEach(cat => {
        const cmds = HOTKEY_COMMANDS.filter(c => c.category === cat);
        if (!cmds.length) return;
        const sec = document.createElement('div');
        sec.className = 'hk-section';
        const title = document.createElement('div');
        title.className = 'hk-section-title';
        title.textContent = HOTKEY_CATEGORY_LABELS[cat];
        sec.appendChild(title);
        cmds.forEach(cmd => {
            const row = document.createElement('div');
            row.className = 'hk-row';
            const label = document.createElement('span');
            label.className = 'hk-label';
            label.textContent = cmd.label + (isCustomized(cmd.id, overrides()) ? ' *' : '');
            const keys = commandBindings(cmd, profile(), overrides());
            const keyWrap = document.createElement('span');
            keyWrap.className = 'hk-keys';
            if (!keys.length) {
                const off = document.createElement('span');
                off.className = 'hk-off';
                off.textContent = '已禁用';
                keyWrap.appendChild(off);
            } else {
                keys.forEach(k => {
                    const kbd = document.createElement('kbd');
                    kbd.className = 'hk-kbd';
                    kbd.textContent = k;
                    keyWrap.appendChild(kbd);
                });
            }
            if (cmd.locked) {
                const lock = document.createElement('span');
                lock.className = 'hk-lock';
                lock.title = '由浏览器原生粘贴处理，不可更改';
                lock.textContent = '原生';
                keyWrap.appendChild(lock);
            } else {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'hk-edit' + (recordingId === cmd.id ? ' recording' : '');
                btn.dataset.act = 'hkRecord';
                btn.dataset.arg = cmd.id;
                btn.title = recordingId === cmd.id ? '按新快捷键，Esc 取消' : '点击录制新快捷键';
                btn.textContent = recordingId === cmd.id ? '录制中…' : '改';
                keyWrap.appendChild(btn);
                if (isCustomized(cmd.id, overrides())) {
                    const rst = document.createElement('button');
                    rst.type = 'button';
                    rst.className = 'hk-reset';
                    rst.dataset.act = 'hkResetOne';
                    rst.dataset.arg = cmd.id;
                    rst.title = '恢复该命令默认键位';
                    rst.textContent = '↺';
                    keyWrap.appendChild(rst);
                }
            }
            row.append(label, keyWrap);
            sec.appendChild(row);
        });
        host.appendChild(sec);
    });
}

function renderFixed(): void {
    const host = $('shortcutFixedGrid');
    host.textContent = '';
    FIXED_INTERACTION_SHORTCUTS.forEach(([label, key]) => {
        const row = document.createElement('div'); row.className = 'shortcut-row';
        const l = document.createElement('span'); l.textContent = label;
        const k = document.createElement('kbd'); k.textContent = key;
        row.appendChild(l); row.appendChild(k); host.appendChild(row);
    });
}

function updateStatus(msg?: string): void {
    const hint = $('hkRecordHint');
    const status = $('hkStatusText');
    if (recordingId) {
        const cmd = HOTKEY_COMMANDS.find(c => c.id === recordingId);
        hint.textContent = `正在为「${cmd?.label || recordingId}」录制新快捷键… 按下组合键；按 Esc 取消`;
        hint.classList.add('recording');
        status.textContent = '按 Esc 取消录制；若按键已被其它命令占用会自动交换或让出。';
    } else {
        hint.classList.remove('recording');
        hint.textContent = '点击右侧键位即可录制新快捷键（按 Esc 取消录制；清空绑定请使用「恢复默认」）';
        status.textContent = msg || `当前：${HOTKEY_PROFILE_LABELS[profile()]} · 自定义保存在本机浏览器，切换习惯时自定义优先；Ctrl/⌘ 等价。`;
    }
}

function cancelRecording(): void {
    recordingId = null;
    if (captureBound) {
        document.removeEventListener('keydown', onCaptureKey, true);
        captureBound = false;
    }
}

async function onCaptureKey(e: KeyboardEvent): Promise<void> {
    if (!recordingId) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
        cancelRecording();
        renderCommands();
        updateStatus();
        return;
    }
    const combo = comboFromEvent(e);
    if (!combo) return; // 纯修饰键，继续等待
    const cmdId = recordingId;
    const name = HOTKEY_COMMANDS.find(c => c.id === cmdId)?.label || '';
    const occupied = findConflict(combo, profile(), overrides(), cmdId);
    if (occupied) {
        cancelRecording();
        renderCommands();
        const ok = await appConfirm(
            `「${combo}」当前已分配给「${occupied.label}」。确定改分配给「${name}」吗？原命令会让出或交换该键位。`,
            { title: '快捷键冲突' }
        );
        if (!ok) { updateStatus('已取消录制，原快捷键未改动'); return; }
    }
    const result = assignOverride(profile(), overrides(), cmdId, combo);
    state.settings.hotkeyOverrides = result.overrides;
    saveSettings();
    cancelRecording();
    renderCommands();
    renderProfileBar();
    updateStatus(result.conflict
        ? `已将「${combo}」设为「${name}」，与「${result.conflict}」冲突并已自动调整。`
        : `已将「${combo}」设为「${name}」。`);
    toast(result.conflict ? `「${combo}」已分配，与「${result.conflict}」冲突已自动处理` : `快捷键已设为 ${combo}`, 'success');
}

export function startRecording(commandId: string): void {
    const cmd = HOTKEY_COMMANDS.find(c => c.id === commandId);
    if (!cmd || cmd.locked) return;
    recordingId = commandId;
    if (!captureBound) {
        document.addEventListener('keydown', onCaptureKey, true);
        captureBound = true;
    }
    renderCommands();
    updateStatus();
}

export function setProfile(p: HotkeyProfile): void {
    if (p !== 'photoshop' && p !== 'illustrator') return;
    cancelRecording();
    state.settings.hotkeyProfile = p;
    saveSettings();
    renderShortcuts();
    toast(`已切换到${HOTKEY_PROFILE_LABELS[p]}`, 'success');
}

export function resetOne(commandId: string): void {
    cancelRecording();
    state.settings.hotkeyOverrides = resetOverride(overrides(), commandId);
    saveSettings();
    renderShortcuts();
    toast('已恢复该命令默认键位', 'success');
}

export function resetAll(): void {
    cancelRecording();
    state.settings.hotkeyOverrides = {};
    saveSettings();
    renderShortcuts();
    toast(`已恢复${HOTKEY_PROFILE_LABELS[profile()]}全部默认键位`, 'success');
}
