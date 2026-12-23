/* 光照羽化 → 真实 Gaussian blur 半径（纯函数，无模块依赖，供 DOM / Canvas / SVG 共用） */
import type { LightSpec } from './types';

/** 羽化 0–100% → 真实 Gaussian blur 半径（模型像素）；锐利部件保留较小系数但仍随羽化变化 */
export function lightBlurPx(spec: Pick<LightSpec, 'feather' | 'role'>): number {
    const f = Number.isFinite(spec.feather) ? Math.max(0, Math.min(100, spec.feather as number)) : 60;
    const base = 2 + f / 100 * 44;
    const mult = spec.role === 'coreSharp' ? 0.08
        : spec.role === 'lamp' ? 0.12
        : spec.role === 'streak' ? 0.07
        : spec.role === 'bokeh' ? 0.18
        : spec.role === 'rim' ? 0.62
        : spec.role === 'ray' ? 0.5
        : spec.role === 'cone' ? 0.85
        : spec.role === 'rimInner' ? 0.65
        : 1;
    return Math.round(Math.max(1, base * mult) * 100) / 100;
}
