import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyHexColor } from '../src/copy-color';

describe('吸管取色后复制色值', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('复制带 # 的大写色标', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        expect(await copyHexColor('a1b2c3')).toBe(true);
        expect(writeText).toHaveBeenCalledWith('#A1B2C3');
    });

    it('已有 # 前缀时不会重复添加', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        expect(await copyHexColor('#4f8ed0')).toBe(true);
        expect(writeText).toHaveBeenCalledWith('#4F8ED0');
    });

    it('无效颜色不写入剪贴板', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        expect(await copyHexColor('not-a-color')).toBe(false);
        expect(writeText).not.toHaveBeenCalled();
    });
});
