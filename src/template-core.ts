/* 模板库数据：内置起步版式（纯数据） */
import type { FontWeight, TextAlign } from './types';

export interface TemplateElementSpec {
    type: 'rect' | 'circle' | 'triangle' | 'star' | 'text';
    x: number;
    y: number;
    w: number;
    h: number;
    fill?: string;
    radius?: number;
    rotation?: number;
    opacity?: number;
    text?: string;
    fontSize?: number;
    fontWeight?: FontWeight;
    align?: TextAlign;
    lineHeight?: number;
    name?: string;
}

export interface CanvasTemplate {
    id: string;
    name: string;
    desc: string;
    w: number;
    h: number;
    elements: TemplateElementSpec[];
}

export const CANVAS_TEMPLATES: CanvasTemplate[] = [
    {
        id: 'poster', name: '渐变海报', desc: '深色背景 + 大标题，适合活动海报', w: 1080, h: 1440,
        elements: [
            { type: 'rect', x: 0, y: 0, w: 1080, h: 1440, fill: '#1c2230', name: '背景' },
            { type: 'circle', x: 620, y: -180, w: 720, h: 720, fill: '#4f6bff', opacity: 0.55, name: '装饰圆' },
            { type: 'circle', x: -220, y: 1050, w: 560, h: 560, fill: '#9b6bff', opacity: 0.4, name: '装饰圆' },
            { type: 'rect', x: 96, y: 760, w: 88, h: 8, fill: '#4f6bff', radius: 4, name: '强调条' },
            { type: 'text', x: 96, y: 810, w: 888, h: 320, fill: '#ffffff', text: '标题文案\n在这里', fontSize: 110, fontWeight: 700, lineHeight: 1.1, name: '主标题' },
            { type: 'text', x: 96, y: 1180, w: 760, h: 60, fill: '#8b94a8', text: '副标题 / 时间地点 / 一句说明', fontSize: 34, fontWeight: 400, name: '副标题' },
            { type: 'text', x: 96, y: 1320, w: 500, h: 48, fill: '#5a6379', text: 'CANVAS STUDIO', fontSize: 24, fontWeight: 500, name: '页脚' }
        ]
    },
    {
        id: 'social-card', name: '社交卡片', desc: '头像 + 正文的资讯卡片，适合社媒配图', w: 1080, h: 1080,
        elements: [
            { type: 'rect', x: 0, y: 0, w: 1080, h: 1080, fill: '#f4f6fb', name: '背景' },
            { type: 'rect', x: 90, y: 170, w: 900, h: 740, fill: '#ffffff', radius: 32, name: '卡片' },
            { type: 'circle', x: 150, y: 250, w: 120, h: 120, fill: '#4f6bff', name: '头像' },
            { type: 'text', x: 300, y: 268, w: 500, h: 56, fill: '#1c2230', text: '作者名称', fontSize: 40, fontWeight: 700, name: '作者' },
            { type: 'text', x: 300, y: 326, w: 500, h: 44, fill: '#8b94a8', text: '@canvas_studio · 刚刚', fontSize: 26, fontWeight: 400, name: '时间' },
            { type: 'text', x: 150, y: 450, w: 780, h: 300, fill: '#1c2230', text: '在这里写上卡片正文。\n支持多行文本，双击即可编辑。', fontSize: 38, fontWeight: 400, lineHeight: 1.5, name: '正文' },
            { type: 'rect', x: 150, y: 820, w: 180, h: 52, fill: '#4f6bff', radius: 26, name: '按钮' },
            { type: 'text', x: 150, y: 830, w: 180, h: 36, fill: '#ffffff', text: '了解更多', fontSize: 24, fontWeight: 500, align: 'center', name: '按钮文字' }
        ]
    },
    {
        id: 'deck-cover', name: '演示封面', desc: '左右分栏的汇报 / 发布会封面', w: 1920, h: 1080,
        elements: [
            { type: 'rect', x: 0, y: 0, w: 1920, h: 1080, fill: '#ffffff', name: '背景' },
            { type: 'rect', x: 0, y: 0, w: 760, h: 1080, fill: '#1c2230', name: '左栏' },
            { type: 'circle', x: 1480, y: -160, w: 620, h: 620, fill: '#4f6bff', opacity: 0.18, name: '装饰圆' },
            { type: 'circle', x: 1360, y: 720, w: 420, h: 420, fill: '#9b6bff', opacity: 0.2, name: '装饰圆' },
            { type: 'text', x: 120, y: 380, w: 540, h: 300, fill: '#ffffff', text: '产品发布会', fontSize: 96, fontWeight: 700, lineHeight: 1.12, name: '主标题' },
            { type: 'text', x: 120, y: 700, w: 520, h: 100, fill: '#8b94a8', text: '2026 · 年度新品说明', fontSize: 34, fontWeight: 400, name: '副标题' },
            { type: 'rect', x: 900, y: 360, w: 720, h: 360, fill: '#f4f6fb', radius: 24, name: '内容占位' },
            { type: 'text', x: 900, y: 760, w: 720, h: 60, fill: '#5a6379', text: '在这里放产品图或数据', fontSize: 30, fontWeight: 500, align: 'center', name: '占位说明' }
        ]
    },
    {
        id: 'sale', name: '促销方图', desc: '电商活动价签，1:1 社交平台', w: 1080, h: 1080,
        elements: [
            { type: 'rect', x: 0, y: 0, w: 1080, h: 1080, fill: '#ffe4a3', name: '背景' },
            { type: 'circle', x: 540, y: 300, w: 420, h: 420, fill: '#e5484d', name: '价签圆' },
            { type: 'text', x: 540, y: 380, w: 420, h: 120, fill: '#ffffff', text: '限时 5 折', fontSize: 76, fontWeight: 900, align: 'center', name: '折扣' },
            { type: 'text', x: 540, y: 520, w: 420, h: 60, fill: '#ffe4a3', text: '仅限本周', fontSize: 32, fontWeight: 500, align: 'center', name: '期限' },
            { type: 'text', x: 90, y: 130, w: 900, h: 100, fill: '#1c2230', text: '年度大促', fontSize: 88, fontWeight: 700, align: 'center', name: '标题' },
            { type: 'text', x: 90, y: 820, w: 900, h: 80, fill: '#5a6379', text: '全场满 300 减 60 · 会员再享 9 折', fontSize: 34, fontWeight: 400, align: 'center', name: '说明' },
            { type: 'rect', x: 330, y: 930, w: 420, h: 72, fill: '#1c2230', radius: 36, name: '按钮' },
            { type: 'text', x: 330, y: 948, w: 420, h: 40, fill: '#ffffff', text: '立即抢购', fontSize: 30, fontWeight: 700, align: 'center', name: '按钮文字' }
        ]
    }
];
