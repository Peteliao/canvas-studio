/* 项目资源引用收集：自动保存、JSON 存档与自包含项目包共用 */
import type { CanvasElement, Model } from './types';

export function collectUsedAssetIds(model: Pick<Model, 'elements' | 'components'>): string[] {
    const used = new Set<string>();
    const collect = (elements: readonly CanvasElement[]): void => elements.forEach(el => {
        if (el.image) { used.add(el.image.assetId); used.add(el.image.originalAssetId); }
        if (el.maskAssetId) used.add(el.maskAssetId);
    });
    collect(model.elements);
    model.components?.forEach(component => collect(component.elements));
    return Array.from(used);
}
