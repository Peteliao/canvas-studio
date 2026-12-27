/* 将超过 GitHub 50MB 建议体积的 OCR ONNX 模型拆分为 <=32MiB 的分片 + 校验清单。
 * 用法：node scripts/split-ocr-models.mjs
 * 清单格式由 src/ocr-model-chunks.ts 解析，运行时并行下载并按 SHA-256 校验后合并。
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODELS_DIR = fileURLToPath(new URL('../public/ocr/models/', import.meta.url));
const CHUNK_SIZE = 32 * 1024 * 1024;
const SPLIT_THRESHOLD = 50 * 1024 * 1024;
const FORMAT = 'canvas-studio-ocr-chunks-v1';

function splitModel(path) {
    const full = readFileSync(path);
    const size = full.byteLength;
    const sha256 = createHash('sha256').update(full).digest('hex');
    const chunkCount = Math.ceil(size / CHUNK_SIZE);
    const chunks = [];
    for (let i = 0; i < chunkCount; i++) {
        const name = `${basename(path)}.part${String(i + 1).padStart(2, '0')}`;
        const part = full.subarray(i * CHUNK_SIZE, Math.min(size, (i + 1) * CHUNK_SIZE));
        writeFileSync(join(dirname(path), name), part);
        chunks.push(name);
    }
    writeFileSync(`${path}.manifest.json`, JSON.stringify({ format: FORMAT, size, chunkSize: CHUNK_SIZE, chunks, sha256 }, null, 2) + '\n');
    unlinkSync(path);
    const merged = Buffer.concat(chunks.map(name => readFileSync(join(dirname(path), name))));
    console.log(`[manifest] ${relative(MODELS_DIR, path).split(sep).join('/')}.manifest.json`);
    if (merged.byteLength !== size || createHash('sha256').update(merged).digest('hex') !== sha256) {
        throw new Error(`分片校验失败：${path}`);
    }
    const maxPart = Math.min(CHUNK_SIZE, size - (chunkCount - 1) * CHUNK_SIZE);
    console.log(`[split] ${relative(MODELS_DIR, path).split(sep).join('/')}: ${(size / 1048576).toFixed(2)} MiB → ${chunkCount} 片 (最大 ${(maxPart / 1048576).toFixed(2)} MiB)`);
}

const chunked = [];
for (const tier of readdirSync(MODELS_DIR)) {
    const dir = join(MODELS_DIR, tier);
    if (!statSync(dir).isDirectory()) continue;
    for (const name of readdirSync(dir)) {
        if (name.endsWith('.onnx.manifest.json')) {
            chunked.push(`${tier}/${name.slice(0, -'.manifest.json'.length)}`);
            continue;
        }
        if (!name.endsWith('.onnx')) continue;
        const path = join(dir, name);
        const size = statSync(path).size;
        if (size > SPLIT_THRESHOLD) {
            splitModel(path);
            chunked.push(`${tier}/${name}`);
        } else {
            console.log(`[keep]  ${tier}/${name}: ${(size / 1048576).toFixed(2)} MiB (单文件)`);
        }
    }
}
chunked.sort();
writeFileSync(join(MODELS_DIR, 'index.json'), JSON.stringify({ format: 'canvas-studio-ocr-models-v1', chunked }, null, 2) + '\n');
console.log(`[index] ocr/models/index.json → ${chunked.length} 个分片模型`);
