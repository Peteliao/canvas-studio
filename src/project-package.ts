/* 自包含项目包：project.json 只保留资源 ID，图片二进制单独放在 assets/ 目录 */
import { VERSION } from './constants';
import type { Model } from './types';
import { validateProject } from './model';
import { remapProjectAssets } from './project-binding';
import { collectUsedAssetIds } from './project-assets';
import { assetExtension, decodeDataURL, encodeDataURL, extensionMime } from './asset-core';
import { createZip, isZipBytes, readZip } from './zip';

export const PROJECT_FORMAT = 'canvas-studio-project';

export interface ProjectPackage { model: Model; assets: Record<string, string>; }

export function buildProjectPackage(model: Model, assets: Record<string, string>, name: string): Uint8Array {
    const ids = collectUsedAssetIds(model);
    const missing: string[] = [];
    const manifest = {
        format: PROJECT_FORMAT,
        version: VERSION,
        name,
        canvas: model.canvas,
        elements: model.elements,
        guides: model.guides || [],
        components: model.components,
        assetIds: ids,
        missingAssetIds: [] as string[]
    };
    const entries = [{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify(manifest)) }];
    for (const id of ids) {
        const dataURL = assets[id];
        if (typeof dataURL !== 'string' || !dataURL.startsWith('data:')) { missing.push(id); continue; }
        try {
            entries.push({
                name: `assets/${id}.${assetExtension(dataURL)}`,
                data: new Uint8Array(decodeDataURL(dataURL).bytes)
            });
        } catch { missing.push(id); }
    }
    manifest.missingAssetIds = missing;
    entries[0].data = new TextEncoder().encode(JSON.stringify(manifest));
    return createZip(entries);
}

/** 解析项目文件字节：zip 项目包直接读取，.canvas JSON 先解析再迁移资源 ID */
export function parseProjectBytes(bytes: Uint8Array, createId: () => string): Model {
    if (isZipBytes(bytes)) {
        const pkg = readProjectPackage(bytes);
        const model = pkg.model;
        model.assets = pkg.assets;
        return model;
    }
    return remapProjectAssets(validateProject(JSON.parse(new TextDecoder().decode(bytes))), createId);
}

export function readProjectPackage(bytes: Uint8Array): ProjectPackage {
    const files = readZip(bytes);
    const raw = files.get('project.json');
    if (!raw) throw new Error('项目包缺少 project.json');
    const manifest = JSON.parse(new TextDecoder().decode(raw)) as Record<string, unknown>;
    if (manifest.format !== PROJECT_FORMAT) throw new Error('不是 Canvas Studio 项目包');
    const model = validateProject(manifest);
    const assets: Record<string, string> = {};
    files.forEach((data, name) => {
        if (!name.startsWith('assets/')) return;
        const file = name.slice('assets/'.length);
        const id = file.replace(/\.[^.]+$/, '');
        const ext = file.includes('.') ? file.slice(file.lastIndexOf('.') + 1) : 'bin';
        if (!/^[A-Za-z0-9_]{1,120}$/.test(id)) return;
        assets[id] = encodeDataURL(data, extensionMime(ext));
    });
    return { model, assets };
}
