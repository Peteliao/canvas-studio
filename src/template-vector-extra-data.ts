/* 高设计感原生矢量模板 · 新增 38 套（V13—V50）汇总 */
import type { VectorTemplate } from './template-core';
import { SOCIAL_TEMPLATES } from './template-vector-extra-social';
import { LANDSCAPE_TEMPLATES } from './template-vector-extra-landscape';
import { INFO_PRINT_TEMPLATES } from './template-vector-extra-info-print';
import { POSTER_TEMPLATES } from './template-vector-extra-poster';
import { POSTER_TEMPLATES_2 } from './template-vector-extra-poster2';

export const VECTOR_TEMPLATES_EXTRA: VectorTemplate[] = [
    ...POSTER_TEMPLATES,
    ...POSTER_TEMPLATES_2,
    ...SOCIAL_TEMPLATES,
    ...LANDSCAPE_TEMPLATES,
    ...INFO_PRINT_TEMPLATES
];
