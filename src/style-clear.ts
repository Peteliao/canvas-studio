/* 样式刷「从有到无」的纯模型操作：源物件没有的属性也要能覆盖目标 */
import type { CanvasElement } from './types';
import { curveFillOn, curveStrokeOn } from './model';

export function elementHasFill(el: CanvasElement): boolean {
    if (el.type === 'line') return false;
    if (el.type === 'curve') return curveFillOn(el);
    return !!el.fill?.enabled;
}

export function elementHasStroke(el: CanvasElement): boolean {
    if (el.type === 'line') return (el.line?.width || 0) > 0;
    if (el.type === 'curve') return curveStrokeOn(el) && (el.line?.width || 0) > 0;
    return (el.stroke?.width || 0) > 0;
}

export function clearElementFill(el: CanvasElement): void {
    if (el.type === 'line') return;
    if (el.curve) el.curve.filled = false;
    if (el.fill) el.fill.enabled = false;
    if (el.type === 'text' && el.text) el.text.runs.forEach(run => { run.color = ''; });
}

export function clearElementStroke(el: CanvasElement): void {
    if (el.type === 'line') {
        if (el.line) el.line.width = 0;
        return;
    }
    if (el.type === 'curve') {
        if (el.curve) el.curve.strokeOn = false;
        if (el.line) el.line.width = 0;
        return;
    }
    if (el.stroke) {
        el.stroke.width = 0;
        el.stroke.gradient = null;
    }
}
