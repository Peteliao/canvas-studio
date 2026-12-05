import type { CanvasElement } from '../types';
import { state } from '../state';
import { $, deepCopy, toast } from '../utils';
import { renderAll } from '../render';
import { commit } from '../history';
import { refreshStudioPanels } from '../tools';
import { renderModelToCanvas } from '../exporter';
import { finishTextEdit } from '../richtext';
import { backupVersion } from '../projects';
import { AiGateway, AiRequestError } from './gateway';
import { extractAppDesignContext } from './app-context';
import { AppTextMeasurer } from './app-measure';
import { resolveForApp, type AppResolvedDesign } from './app-resolve';
import {
    getPreset,
    modelOptionsFor,
    PROVIDER_PRESETS,
    validateProviderConfig,
    type ProviderConfig
} from './providers';
import {
    loadAiSettings,
    maskKey,
    saveAiSettings,
    type AiSettings
} from './storage';
import type { AiDesignBlueprint } from './types';

interface AiVariant {
    blueprint: AiDesignBlueprint;
    resolved: AppResolvedDesign;
    warnings: string[];
}

let settings: AiSettings = loadAiSettings();
let variants: AiVariant[] = [];
let busy = false;
let controller: AbortController | null = null;
const selectedStyles = new Set<string>();
const measurer = new AppTextMeasurer();
const extraHeadersInput = $<HTMLInputElement>('aiExtraHeaders');
const extraBodyInput = $<HTMLInputElement>('aiExtraBody');
const reuseExistingInput = $<HTMLInputElement>('aiReuseExisting');
const copyGroup = $('aiCopyGroup');
const existingInfo = $('aiExistingInfo');

const setStatus = (target: HTMLElement | null, message: string, tone: 'normal' | 'working' | 'success' | 'error' = 'normal'): void => {
    if (!target) return;
    target.textContent = message;
    target.classList.toggle('working', tone === 'working');
    target.classList.toggle('success', tone === 'success');
    target.classList.toggle('error', tone === 'error');
};

const errorText = (error: unknown): string => {
    if (error instanceof AiRequestError) {
        return error.detail && !error.message.includes(error.detail)
            ? `${error.message}\n${error.detail}` : error.message;
    }
    return error instanceof Error ? error.message : String(error);
};

const showWarnings = (warnings: string[]): void => {
    const box = $<HTMLDetailsElement>('aiWarnings');
    const list = $<HTMLUListElement>('aiWarningList');
    const count = $('aiWarningCount');
    const unique = [...new Set(warnings.filter(Boolean))];
    if (!unique.length) {
        box.hidden = true;
        list.replaceChildren();
        return;
    }
    box.hidden = false;
    count.textContent = `(${unique.length})`;
    list.replaceChildren(...unique.map(text => {
        const li = document.createElement('li');
        li.textContent = text;
        return li;
    }));
};

const stylePrompt = (): string =>
    [...selectedStyles, $<HTMLInputElement>('aiStyleExtra').value.trim()].filter(Boolean).join('；');

const setBusy = (value: boolean, label = '生成中'): void => {
    busy = value;
    $<HTMLButtonElement>('aiGenerate').disabled = value;
    $<HTMLButtonElement>('aiCancel').hidden = !value;
    const status = $('aiStatus');
    if (value) setStatus(status, `${label}…`, 'working');
};

const openModal = (): void => {
    const modal = $('aiModal');
    fillSettingsForm();
    modal.style.display = 'flex';
    syncModeUi();
    $<HTMLDetailsElement>('aiSettings').open = !settings.config.apiKey.trim();
    if (!$<HTMLInputElement>('aiCopy').value.trim()) {
        const existing = state.model.elements
            .filter(el => el.type === 'text' && el.text)
            .map(el => el.text!.runs.map(run => run.text).join(''))
            .join('\n')
            .trim();
        if (existing) $<HTMLInputElement>('aiCopy').value = existing.slice(0, 1800);
    }
    if (!reuseExistingInput.checked) $<HTMLTextAreaElement>('aiCopy').focus();
};

const closeModal = (): void => {
    if (busy) controller?.abort();
    $('aiModal').style.display = 'none';
};

const fillPresetOptions = (): void => {
    const select = $<HTMLSelectElement>('aiPreset');
    select.replaceChildren(...PROVIDER_PRESETS.map(preset => {
        const option = document.createElement('option');
        option.value = preset.id;
        option.textContent = preset.label;
        return option;
    }));
};

const updateModelList = (presetId: string): void => {
    $<HTMLDataListElement>('aiModelList').replaceChildren(...modelOptionsFor(presetId).map(model => {
        const option = document.createElement('option');
        option.value = model.id;
        option.label = model.label;
        return option;
    }));
};

const applyPresetDefaults = (presetId: string): void => {
    const preset = getPreset(presetId);
    $<HTMLSelectElement>('aiProtocol').value = preset.protocol;
    $<HTMLInputElement>('aiBaseUrl').value = preset.baseUrl;
    $<HTMLInputElement>('aiModel').value = preset.defaultModel;
    $<HTMLSelectElement>('aiJsonMode').value = 'auto';
    updateModelList(presetId);
    const note = $('aiPresetNote');
    note.textContent = `${preset.note || ''}${preset.requiresApiKey ? ' 需要 API Key。' : ' 无需 Key。'}`;
};

const fillSettingsForm = (): void => {
    const config = settings.config;
    $<HTMLSelectElement>('aiPreset').value = config.presetId;
    $<HTMLSelectElement>('aiProtocol').value = config.protocol;
    $<HTMLInputElement>('aiBaseUrl').value = config.baseUrl;
    $<HTMLInputElement>('aiApiKey').value = config.apiKey;
    $<HTMLInputElement>('aiModel').value = config.model;
    $<HTMLSelectElement>('aiJsonMode').value = config.jsonMode || 'auto';
    $<HTMLInputElement>('aiVision').checked = config.vision;
    $<HTMLInputElement>('aiVisionModel').checked = config.vision;
    $<HTMLInputElement>('aiRememberKey').checked = settings.rememberKey;
    $<HTMLInputElement>('aiMaxTokens').value = String(config.maxOutputTokens);
    extraHeadersInput.value = config.extraHeaders ? JSON.stringify(config.extraHeaders) : '';
    extraBodyInput.value = config.extraBody ? JSON.stringify(config.extraBody) : '';
    updateModelList(config.presetId);
    const preset = getPreset(config.presetId);
    $('aiPresetNote').textContent = `${preset.note || ''}${preset.requiresApiKey ? ' 需要 API Key。' : ' 无需 Key。'}`;
    setStatus($('aiSettingsStatus'), config.apiKey ? `当前 Key：${maskKey(config.apiKey)}` : '填写 Base URL、Key 与模型后可测试连接。');
};

const parseJsonObject = (raw: string, label: string): Record<string, unknown> | undefined => {
    const value = raw.trim();
    if (!value) return undefined;
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        throw new Error(`${label} 不是合法 JSON`);
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error(`${label} 必须是 JSON 对象`);
    }
    return parsed as Record<string, unknown>;
};

const readSettingsForm = (): ProviderConfig | null => {
    const preset = getPreset($<HTMLSelectElement>('aiPreset').value);
    const protocol = $<HTMLSelectElement>('aiProtocol').value as ProviderConfig['protocol'];
    const apiKeyHeader = preset.id === 'custom'
        ? protocol === 'anthropic' ? 'x-api-key' : protocol === 'gemini' ? 'x-goog-api-key' : 'authorization'
        : preset.apiKeyHeader;
    let extraHeaders: Record<string, string> | undefined;
    let extraBody: Record<string, unknown> | undefined;
    try {
        const headers = parseJsonObject(extraHeadersInput.value, '附加请求头');
        if (headers) {
            extraHeaders = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, String(value)]));
        }
        extraBody = parseJsonObject(extraBodyInput.value, '附加请求体');
    } catch (error) {
        setStatus($('aiSettingsStatus'), error instanceof Error ? error.message : String(error), 'error');
        return null;
    }
    const config: ProviderConfig = {
        ...settings.config,
        presetId: preset.id,
        protocol,
        baseUrl: $<HTMLInputElement>('aiBaseUrl').value.trim(),
        apiKey: $<HTMLInputElement>('aiApiKey').value.trim(),
        model: $<HTMLInputElement>('aiModel').value.trim(),
        vision: $<HTMLInputElement>('aiVision').checked || $<HTMLInputElement>('aiVisionModel').checked,
        maxOutputTokens: Number($<HTMLInputElement>('aiMaxTokens').value) || 3000,
        temperature: settings.config.temperature,
        apiKeyHeader,
        jsonMode: $<HTMLSelectElement>('aiJsonMode').value as ProviderConfig['jsonMode'],
        extraHeaders,
        extraBody,
        timeoutMs: 90_000
    };
    const issues = validateProviderConfig(config);
    if (issues.length) {
        setStatus($('aiSettingsStatus'), issues.join('；'), 'error');
        return null;
    }
    return config;
};

const saveSettings = (): void => {
    const config = readSettingsForm();
    if (!config) return;
    settings = {
        config,
        rememberKey: $<HTMLInputElement>('aiRememberKey').checked,
        visionThumbnails: true
    };
    saveAiSettings(settings);
    setStatus($('aiSettingsStatus'), `设置已保存。Key：${maskKey(config.apiKey)}`, 'success');
    toast('AI 接口设置已保存');
};

const testConnection = async (): Promise<void> => {
    const config = readSettingsForm();
    if (!config) return;
    const button = $<HTMLButtonElement>('aiTest');
    button.disabled = true;
    setStatus($('aiSettingsStatus'), '正在连接…', 'working');
    try {
        const gateway = new AiGateway(config, { maxRetries: 0 });
        const result = await gateway.testConnection();
        setStatus($('aiSettingsStatus'), result.message, 'success');
    } catch (error) {
        setStatus($('aiSettingsStatus'), errorText(error), 'error');
    } finally {
        button.disabled = false;
    }
};

const syncModeUi = (): void => {
    const reuse = reuseExistingInput.checked;
    copyGroup.style.display = reuse ? 'none' : 'block';
    existingInfo.style.display = reuse ? 'block' : 'none';
};

const requireConfig = (): boolean => {
    const preset = getPreset(settings.config.presetId);
    if (preset.requiresApiKey && !settings.config.apiKey.trim()) {
        setStatus($('aiStatus'), '当前服务商需要 API Key，请展开「接口设置」填写后再生成。', 'error');
        $<HTMLDetailsElement>('aiSettings').open = true;
        return false;
    }
    return true;
};

const renderResults = async (): Promise<void> => {
    const grid = $('aiResults');
    const empty = $('aiEmpty');
    grid.replaceChildren();
    if (!variants.length) {
        empty.hidden = false;
        $('aiResultsHint').textContent = '尚未生成';
        return;
    }
    empty.hidden = true;
    $('aiResultsHint').textContent = `${variants.length} 个方案 · 本地渲染`;
    const cw = state.model.canvas.w;
    const ch = state.model.canvas.h;
    const scale = 360 / Math.max(1, cw);
    for (const [index, variant] of variants.entries()) {
        const card = document.createElement('article');
        card.className = 'ai-result-card';
        const body = document.createElement('div');
        body.className = 'ai-result-body';
        const title = document.createElement('div');
        title.className = 'ai-result-title';
        const name = document.createElement('span');
        name.textContent = `方案 ${index + 1}`;
        const tag = document.createElement('span');
        tag.className = 'ai-hint';
        const scales = Object.values(variant.resolved.stats.stackScales);
        const minScale = scales.length ? Math.min(...scales) : 1;
        tag.textContent = minScale < 0.999 ? `${Math.round(minScale * 100)}%` : '原始字号';
        title.append(name, tag);
        const meta = document.createElement('div');
        meta.className = 'ai-result-meta';
        meta.textContent = `${variant.resolved.stats.textLayers} 个文字 · ${variant.resolved.stats.usedAssetIds.length} 个素材`;
        const apply = document.createElement('button');
        apply.type = 'button';
        apply.className = 'btn-primary';
        apply.textContent = '应用此方案';
        apply.addEventListener('click', () => void applyVariant(index));
        body.append(title, meta, apply);
        card.appendChild(body);
        grid.appendChild(card);
        try {
            const canvas = await renderModelToCanvas(scale, {
                elements: variant.resolved.elements as CanvasElement[],
                transparent: true,
                bounds: { x: 0, y: 0, w: cw, h: ch }
            });
            canvas.style.width = '100%';
            canvas.style.height = 'auto';
            card.insertBefore(canvas, body);
        } catch {
            // 预览失败不影响应用；按钮仍可用
        }
    }
};

const generate = async (): Promise<void> => {
    if (busy) return;
    const reuseExisting = reuseExistingInput.checked;
    const copy = $<HTMLTextAreaElement>('aiCopy').value.trim();
    if (!reuseExisting && !copy) {
        setStatus($('aiStatus'), '请先填写新增文案，或勾选「调整页面现有文字与图片」。', 'error');
        $<HTMLTextAreaElement>('aiCopy').focus();
        return;
    }
    if (!requireConfig()) return;
    controller = new AbortController();
    setBusy(true, '分析素材');
    showWarnings([]);
    setStatus($('aiStatus'), '正在提取页面素材与文案…', 'working');
    try {
        if (typeof document.fonts !== 'undefined' && document.fonts.ready) await document.fonts.ready;
        const context = await extractAppDesignContext({
            userCopy: reuseExisting ? '' : copy,
            stylePrompt: stylePrompt(),
            reuseExisting
        });
        if (reuseExisting && !(context.textLayers?.length) && !copy) {
            setStatus($('aiStatus'), '画布上没有文字图层。请取消「调整现有图层」，或填写新增文案后再生成。', 'error');
            return;
        }
        const sourceElements = deepCopy(state.model.elements);
        const warnings: string[] = [];
        if (!context.assets.length) warnings.push('画布上没有可用图片素材，本次将生成纯文字版式。');
        setStatus($('aiStatus'), '正在请求模型并校验设计蓝图…', 'working');
        const gateway = new AiGateway(
            { ...settings.config, vision: $<HTMLInputElement>('aiVision').checked },
            {
                onAttempt: (attempt) => {
                    if (attempt > 1) setStatus($('aiStatus'), `请求失败，正在进行第 ${attempt} 次尝试…`, 'working');
                }
            }
        );
        const envelope = await gateway.generateDesigns(context, {
            variantCount: Number($<HTMLSelectElement>('aiVariantCount').value),
            signal: controller.signal
        });
        warnings.push(...envelope.warnings);
        const resolvedVariants: AiVariant[] = [];
        for (const [index, blueprint] of envelope.designs.entries()) {
            try {
                // 首次解析会触发字体子集加载；等待字体与布局刷新后再解析一次，确保行高准确。
                await resolveForApp({ blueprint, context, measurer, sourceElements, reuseExisting });
                if (typeof document !== 'undefined' && document.fonts?.ready) await document.fonts.ready;
                await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
                const resolved = await resolveForApp({ blueprint, context, measurer, sourceElements, reuseExisting });
                resolvedVariants.push({
                    blueprint,
                    resolved,
                    warnings: resolved.warnings.map(warning => `方案 ${index + 1}：${warning}`)
                });
                warnings.push(...resolved.warnings.map(warning => `方案 ${index + 1}：${warning}`));
            } catch (error) {
                warnings.push(`方案 ${index + 1} 排版失败：${errorText(error)}`);
            }
        }
        if (!resolvedVariants.length) throw new Error('所有方案都无法排版，请重试或精简文案');
        variants = resolvedVariants;
        await renderResults();
        showWarnings(warnings);
        setStatus(
            $('aiStatus'),
            `生成完成：${variants.length} 个方案，${envelope.latencyMs} ms。选择一个方案应用到画布。`,
            'success'
        );
    } catch (error) {
        if (error instanceof AiRequestError && error.code === 'aborted') {
            setStatus($('aiStatus'), '请求已取消。');
        } else {
            setStatus($('aiStatus'), errorText(error), 'error');
            toast('AI 排版失败，请检查接口设置', 'error');
        }
    } finally {
        controller = null;
        setBusy(false);
    }
};

const applyVariant = async (index: number): Promise<void> => {
    const variant = variants[index];
    if (!variant || busy) return;
    setBusy(true, '应用方案');
    setStatus($('aiStatus'), '正在保存 AI 设计前备份…', 'working');
    try {
        if (state.isTextEditing) finishTextEdit();
        await backupVersion(`AI 设计前备份 · 方案 ${index + 1}`);
        state.model.elements = variant.resolved.elements as CanvasElement[];
        state.selection = [];
        state.guideSel = null;
        renderAll();
        refreshStudioPanels();
        commit();
        closeModal();
        toast(`方案 ${index + 1} 已应用，可用 Ctrl+Z 撤销`, 'success');
    } catch (error) {
        setStatus($('aiStatus'), errorText(error), 'error');
        toast('应用方案失败', 'error');
    } finally {
        setBusy(false);
    }
};

const bindEvents = (): void => {
    $('btnAiLayout')?.addEventListener('click', openModal);
    $('aiClose').addEventListener('click', closeModal);
    $('aiCancel').addEventListener('click', () => controller?.abort());
    $('aiGenerate').addEventListener('click', () => void generate());
    $('aiTest').addEventListener('click', () => void testConnection());
    $('aiSaveSettings').addEventListener('click', saveSettings);
    $('aiToggleKey').addEventListener('click', () => {
        const input = $<HTMLInputElement>('aiApiKey');
        const visible = input.type === 'text';
        input.type = visible ? 'password' : 'text';
        $('aiToggleKey').textContent = visible ? '显示' : '隐藏';
    });
    $('aiPreset').addEventListener('change', () => {
        $<HTMLInputElement>('aiApiKey').value = '';
        extraHeadersInput.value = '';
        extraBodyInput.value = '';
        applyPresetDefaults($<HTMLSelectElement>('aiPreset').value);
        setStatus($('aiSettingsStatus'), '已载入服务商默认值，Key 已清空。');
    });
    $('aiModel').addEventListener('change', () => {
        const preset = getPreset($<HTMLSelectElement>('aiPreset').value);
        const option = preset.models.find(model => model.id === $<HTMLInputElement>('aiModel').value);
        if (option?.vision) {
            $<HTMLInputElement>('aiVision').checked = true;
            $<HTMLInputElement>('aiVisionModel').checked = true;
        }
    });
    $('aiVision').addEventListener('change', () => {
        $<HTMLInputElement>('aiVisionModel').checked = $<HTMLInputElement>('aiVision').checked;
    });
    reuseExistingInput.addEventListener('change', syncModeUi);
    document.querySelectorAll<HTMLButtonElement>('[data-ai-style]').forEach(chip => {
        chip.addEventListener('click', () => {
            const style = chip.dataset.aiStyle || '';
            if (!style) return;
            if (selectedStyles.has(style)) {
                selectedStyles.delete(style);
                chip.classList.remove('active');
            } else {
                selectedStyles.add(style);
                chip.classList.add('active');
            }
        });
    });
};

export function initAiLayout(): void {
    if (!$('aiModal')) return;
    fillPresetOptions();
    fillSettingsForm();
    bindEvents();
    syncModeUi();
    setStatus($('aiStatus'), '填写文案后生成。接口未配置时，可先展开「接口设置」。');
    setStatus($('aiSettingsStatus'), settings.config.apiKey ? `当前 Key：${maskKey(settings.config.apiKey)}` : '填写 Base URL、Key 与模型后可测试连接。');
    // 清理旧版本中可能残留的未记住 Key 的提示
    if (!settings.rememberKey) {
        const keyInput = $<HTMLInputElement>('aiApiKey');
        if (keyInput.value && !settings.config.apiKey) keyInput.value = '';
    }
}
