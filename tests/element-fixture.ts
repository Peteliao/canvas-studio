import type { CanvasElement, ElementType } from '../src/types';

const FILL = {
    enabled: true, mode: 'solid' as const, color: '#112233', start: '#112233', end: '#112233',
    stops: [{ color: '#112233', pos: 0 }, { color: '#112233', pos: 100 }],
    angle: 90, posX: 50, posY: 50, alpha: 1
};

export function makeEl(id: string, type: ElementType, x: number, y: number, w = 100, h = 100): CanvasElement {
    return {
        id, type, x, y, w, h,
        rotation: 0, skewX: 0, skewY: 0, pivotX: 0.5, pivotY: 0.5, zIndex: 1,
        flipX: false, flipY: false,
        locked: false, exportVisible: true, opacity: 1, borderRadius: 0, shapeParams: {},
        fill: { ...FILL, stops: FILL.stops.map(s => ({ ...s })) },
        text: null, line: null, curve: null, image: null, maskAssetId: null,
        name: id, visible: true, groupId: null, linkId: null,
        stroke: { color: '#334455', width: 2, style: 'solid', align: 'center', gradient: null },
        shadow: { enabled: false, type: 'drop', color: '#000000', x: 0, y: 0, blur: 0, opacity: 1 },
        blendMode: 'normal', effectTint: null,
        componentId: null, componentInstanceId: null, componentSourceId: null
    };
}
