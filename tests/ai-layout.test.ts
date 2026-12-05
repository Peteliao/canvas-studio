import { describe, expect, it } from 'vitest';
import { parseDesignResponse, parsePatchResponse } from '../src/ai/blueprint';
import { AiGateway } from '../src/ai/gateway';
import { createProviderConfig } from '../src/ai/providers';
import type { AiDesignBlueprint, DesignContext } from '../src/ai/types';

const context: DesignContext = {
    canvas: { width: 800, height: 800, safeMarginPx: 32 },
    availableFonts: ['思源黑体', '思源宋体', '微软雅黑'],
    assets: [
        {
            assetId: 'img_1', elementId: 'el_img_1', layerName: '产品图', kind: 'image',
            width: 1200, height: 800, aspectRatio: 1.5, dominantColors: ['#0f172a'], avgBrightness: 0.2
        }
    ],
    userCopy: '秋季新品上市。轻盈保暖，从容出行。',
    locale: 'zh-CN'
};

const blueprint = (): AiDesignBlueprint => ({
    theme: {
        background: { type: 'gradient', colors: ['#0f172a', '#1e293b'], angle: 135 },
        palette: { primary: '#0f172a', textMain: '#ffffff', textMuted: '#cbd5e1', accent: '#f59e0b' }
    },
    visualLayers: [{
        kind: 'place_asset', assetId: 'img_1',
        boxPercent: { x: 0, y: 0, w: 1, h: 0.6 }, fit: 'cover', zRole: 'hero'
    }],
    textStacks: [{
        id: 'main', anchorPercent: { x: 0.08, y: 0.66, maxWidthPercent: 0.84 },
        align: 'left', gapPx: 18,
        items: [
            { role: 'headline', text: '秋季新品上市', fontFamily: '思源黑体', fontWeight: 700, fontSizeRatio: 0.075, lineHeight: 1.15, color: '#ffffff' },
            { role: 'body', text: '轻盈保暖，从容出行。', fontFamily: '思源黑体', fontWeight: 400, fontSizeRatio: 0.026, lineHeight: 1.6, color: '#cbd5e1' }
        ]
    }]
});

describe('AI layout integration', () => {
    it('preserves fine-grained font ratios instead of rounding to 2 decimals', () => {
        const parsed = parseDesignResponse({ designs: [blueprint()] }, context);
        expect(parsed.designs[0].textStacks[0].items[0].fontSizeRatio).toBe(0.075);
        expect(parsed.designs[0].textStacks[0].items[1].fontSizeRatio).toBe(0.026);
    });

    it('drops visual layers that reference missing assets', () => {
        const raw = blueprint();
        raw.visualLayers = [{ ...raw.visualLayers[0], assetId: 'missing' }];
        const parsed = parseDesignResponse({ designs: [raw] }, context);
        expect(parsed.designs[0].visualLayers).toHaveLength(0);
        expect(parsed.warnings.some(message => message.includes('不存在'))).toBe(true);
    });

    it('validates patch actions and rejects unusable payloads', () => {
        const parsed = parsePatchResponse({ actions: [{ op: 'update_text', layerId: 'el_1', text: '新标题' }] });
        expect(parsed.actions).toHaveLength(1);
        expect(() => parsePatchResponse({ actions: [] })).toThrow();
    });


    it('reuses existing text and images by elementId instead of inventing content', () => {
        const existingContext: DesignContext = {
            ...context,
            reuseExisting: true,
            textLayers: [{
                elementId: 'el_text_1',
                text: '现有原始标题',
                layerName: '主标题',
                box: { x: 20, y: 20, width: 300, height: 60 },
                fontFamily: '思源黑体',
                fontSize: 48,
                fontWeight: 700,
                color: '#111827',
                align: 'left'
            }]
        };
        const raw = blueprint();
        raw.visualLayers = [{
            kind: 'place_asset', elementId: 'el_img_1', assetId: 'wrong_asset',
            boxPercent: { x: 0, y: 0, w: 1, h: 0.6 }, fit: 'cover', zRole: 'hero'
        }];
        raw.textStacks[0].items = [{
            elementId: 'el_text_1', role: 'headline', text: 'AI 试图改写',
            fontFamily: '思源黑体', fontWeight: 700, fontSizeRatio: 0.075,
            lineHeight: 1.2, color: '#ffffff'
        }];
        const parsed = parseDesignResponse({ designs: [raw] }, existingContext);
        expect(parsed.designs[0].textStacks[0].items[0].text).toBe('现有原始标题');
        expect(parsed.designs[0].textStacks[0].items[0].elementId).toBe('el_text_1');
        expect(parsed.designs[0].visualLayers[0]).toMatchObject({
            elementId: 'el_img_1', assetId: 'img_1'
        });
    });

    it('drops text items without elementId in existing-layer mode', () => {
        const existingContext: DesignContext = {
            ...context,
            reuseExisting: true,
            textLayers: [{
                elementId: 'el_text_1', text: '原有文字', layerName: '文字',
                box: { x: 0, y: 0, width: 100, height: 40 }, fontFamily: '思源黑体',
                fontSize: 24, fontWeight: 400, color: '#000000', align: 'left'
            }]
        };
        const raw = blueprint();
        expect(() => parseDesignResponse({ designs: [raw] }, existingContext)).toThrow();
    });
    it('calls an OpenAI-compatible endpoint and parses a fenced blueprint', async () => {
        const calls: Array<{ url: string; body: string; headers: Record<string, string> }> = [];
        const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
            calls.push({ url: String(input), body: String(init?.body ?? ''), headers: (init?.headers ?? {}) as Record<string, string> });
            return new Response(JSON.stringify({
                choices: [{ message: { content: '```json\n' + JSON.stringify({ designs: [blueprint()] }) + '\n```' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 10, completion_tokens: 20 }
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }) as typeof fetch;
        const gateway = new AiGateway(createProviderConfig('custom', {
            apiKey: 'sk-test', baseUrl: 'https://proxy.example.com/v1', model: 'mock', jsonMode: 'json_object'
        }), { fetchImpl });
        const result = await gateway.generateDesigns(context, { variantCount: 1 });
        expect(calls).toHaveLength(1);
        expect(calls[0].url).toBe('https://proxy.example.com/v1/chat/completions');
        expect(calls[0].headers.Authorization).toBe('Bearer sk-test');
        expect(result.designs).toHaveLength(1);
        expect(result.usage.outputTokens).toBe(20);
    });
});
