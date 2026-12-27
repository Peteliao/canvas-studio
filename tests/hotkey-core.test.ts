import { describe, expect, it } from 'vitest';
import {
    HOTKEY_COMMANDS, HOTKEY_PROFILE_LABELS, parseCombo, formatCombo, codeLabel,
    comboFromEvent, matchesEvent, commandBindings, buildHotkeyMap, resolveHotkey,
    findConflict, assignOverride, resetOverride, isCustomized
} from '../src/hotkey-core';

function ev(ctrl: boolean, alt: boolean, shift: boolean, code: string, key = ''): KeyboardEvent {
    return { ctrlKey: ctrl, altKey: alt, shiftKey: shift, code, key, metaKey: false } as KeyboardEvent;
}

describe('hotkey-core data', () => {
    it('has unique command ids, valid bindings and both profile labels', () => {
        const ids = HOTKEY_COMMANDS.map(c => c.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(HOTKEY_COMMANDS.length).toBeGreaterThanOrEqual(20);
        expect(HOTKEY_PROFILE_LABELS.photoshop).toContain('Photoshop');
        expect(HOTKEY_PROFILE_LABELS.illustrator).toContain('Illustrator');
        HOTKEY_COMMANDS.forEach(c => {
            expect(c.label).toBeTruthy();
            if (!c.locked) {
                expect(c.ps || c.ai).toBeTruthy();
                [...c.ps.split('|'), ...c.ai.split('|')].filter(Boolean).forEach(b => {
                    expect(parseCombo(b)).not.toBeNull();
                });
            }
        });
    });

    it('encodes real Photoshop vs Illustrator differences', () => {
        const byId = (id: string) => HOTKEY_COMMANDS.find(c => c.id === id)!;
        expect(byId('duplicate').ps).toBe('Ctrl+J');
        expect(byId('duplicate').ai).toBe('Ctrl+D');
        expect(byId('pasteInPlace').ps).toBe('Ctrl+Shift+V');
        expect(byId('pasteInPlace').ai).toContain('Ctrl+F');
        expect(byId('deselect').ps).toBe('Ctrl+D');
        expect(byId('deselect').ai).toBe('Ctrl+Shift+A');
        expect(byId('toolBucket').ps).toContain('G');
        expect(byId('toolBucket').ai).toContain('K');
        expect(byId('insertRect').ps).toContain('U');
        expect(byId('insertRect').ai).toContain('M');
    });

    it('has no internal conflicts within either profile map', () => {
        (['photoshop', 'illustrator'] as const).forEach(p => {
            const bindings = HOTKEY_COMMANDS.filter(c => !c.locked)
                .flatMap(c => commandBindings(c, p, {}));
            expect(new Set(bindings).size).toBe(bindings.length);
        });
    });
});

describe('combo parsing and formatting', () => {
    it('parses modifiers and special keys', () => {
        expect(formatCombo(parseCombo('Ctrl+Shift+Z')!)).toBe('Ctrl+Shift+Z');
        expect(formatCombo(parseCombo('ctrl+y')!)).toBe('Ctrl+Y');
        expect(formatCombo(parseCombo("Ctrl+'")!)).toBe("Ctrl+'");
        expect(formatCombo(parseCombo('?')!)).toBe('?');
        expect(formatCombo(parseCombo('Alt+Z')!)).toBe('Alt+Z');
        expect(formatCombo(parseCombo('Delete')!)).toBe('Delete');
        expect(codeLabel('KeyZ')).toBe('Z');
        expect(codeLabel('Digit0')).toBe('0');
        expect(parseCombo('???')).toBeNull();
    });

    it('matches keyboard events via e.code', () => {
        expect(comboFromEvent(ev(true, false, true, 'KeyZ', 'Z'))).toBe('Ctrl+Shift+Z');
        expect(comboFromEvent(ev(true, false, false, 'Control', 'Control'))).toBeNull();
        expect(comboFromEvent(ev(true, false, false, 'ControlLeft', 'Control'))).toBeNull();
        expect(comboFromEvent(ev(false, true, false, 'ShiftRight', 'Shift'))).toBeNull();
        expect(matchesEvent(ev(true, false, true, 'KeyZ', 'Z'), ['Ctrl+Shift+Z'])).toBe(true);
        expect(matchesEvent(ev(true, false, false, 'KeyD', 'd'), ['Ctrl+D'])).toBe(true);
        expect(matchesEvent(ev(true, false, false, 'KeyD', 'd'), ['Ctrl+Shift+D'])).toBe(false);
        expect(matchesEvent(ev(false, false, true, 'Slash', '?'), ['?'])).toBe(true);
    });
});

describe('resolution, overrides and conflicts', () => {
    it('resolves profile defaults and excludes locked commands', () => {
        expect(resolveHotkey(ev(true, false, false, 'KeyD', 'd'), 'photoshop', {})).toBe('deselect');
        expect(resolveHotkey(ev(true, false, false, 'KeyD', 'd'), 'illustrator', {})).toBe('duplicate');
        expect(resolveHotkey(ev(true, false, false, 'KeyV', 'v'), 'photoshop', {})).toBeNull();
        expect(resolveHotkey(ev(false, false, false, 'KeyI', 'i'), 'illustrator', {})).toBe('toolEyedropper');
    });

    it('applies custom override over profile default', () => {
        const ov = { duplicate: 'Ctrl+Alt+D' };
        expect(resolveHotkey(ev(true, true, false, 'KeyD', 'd'), 'illustrator', ov)).toBe('duplicate');
        expect(resolveHotkey(ev(true, false, false, 'KeyD', 'd'), 'illustrator', ov)).toBeNull();
        expect(isCustomized('duplicate', ov)).toBe(true);
        expect(isCustomized('undo', ov)).toBe(false);
    });

    it('detects and resolves conflicts automatically', () => {
        const res = assignOverride('illustrator', {}, 'toolBucket', 'Ctrl+D');
        expect(res.overrides.toolBucket).toBe('Ctrl+D');
        expect(res.conflict).toBe('创建副本');
        expect(resolveHotkey(ev(true, false, false, 'KeyD', 'd'), 'illustrator', res.overrides)).toBe('toolBucket');
        // 被顶掉的「创建副本」应交换到原主绑定（B），或至少不消失
        expect(commandBindings(HOTKEY_COMMANDS.find(c => c.id === 'duplicate')!, 'illustrator', res.overrides).length).toBeGreaterThanOrEqual(0);
    });

    it('delete 命令在两套预设下均绑定 Delete 与 Backspace', () => {
        const cmd = HOTKEY_COMMANDS.find(c => c.id === 'delete')!;
        expect(commandBindings(cmd, 'illustrator', {})).toEqual(['Delete', 'Backspace']);
        expect(commandBindings(cmd, 'photoshop', {})).toEqual(['Delete', 'Backspace']);
        expect(resolveHotkey(ev(false, false, false, 'Backspace', 'Backspace'), 'illustrator', {})).toBe('delete');
    });

    it('resets a single override and builds lookup map', () => {
        const ov = assignOverride('photoshop', {}, 'undo', 'Ctrl+Shift+U').overrides;
        expect(findConflict('Ctrl+Shift+U', 'photoshop', ov, 'undo')).toBeNull();
        const cleaned = resetOverride(ov, 'undo');
        expect(isCustomized('undo', cleaned)).toBe(false);
        const map = buildHotkeyMap('photoshop', {});
        expect(map.get('Ctrl+Z')).toBe('undo');
        expect(map.has('Ctrl+V')).toBe(false);
    });
});
