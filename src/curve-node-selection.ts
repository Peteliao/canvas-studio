import type { CurveNode, CurveNodeSelection } from './types';

/** Return the valid selected node indexes, preserving path order and removing duplicates. */
export function curveNodeIndices(selection: CurveNodeSelection | null, id: string, count: number): number[] {
    if (!selection || selection.id !== id || count <= 0) return [];
    const raw = selection.indices?.length ? selection.indices : [selection.i];
    return [...new Set(raw)].filter(i => Number.isInteger(i) && i >= 0 && i < count).sort((a, b) => a - b);
}

/** Select a node, or Shift-toggle it while keeping at least one active node selected. */
export function selectCurveNode(
    selection: CurveNodeSelection | null, id: string, index: number, count: number, additive = false
): CurveNodeSelection | null {
    if (!Number.isInteger(index) || index < 0 || index >= count) return selection;
    const current = curveNodeIndices(selection, id, count);
    if (!additive || !current.length) return { id, i: index, indices: [index] };
    const next = current.includes(index) ? current.filter(i => i !== index) : [...current, index];
    if (!next.length) return { id, i: index, indices: [index] };
    return { id, i: next[next.length - 1], indices: next };
}

/** Move selected anchors and their handles by one shared local-coordinate delta. */
export function translateCurveNodes(
    nodes: CurveNode[], origins: { i: number; ox: number; oy: number }[], dx: number, dy: number
): void {
    const limit = (v: number): number => Math.min(4, Math.max(-3, Math.round(v * 1000) / 1000));
    origins.forEach(origin => {
        const node = nodes[origin.i];
        if (!node) return;
        const x = limit(origin.ox + dx), y = limit(origin.oy + dy);
        const mx = x - node.x, my = y - node.y;
        node.x = x; node.y = y;
        node.ix = limit(node.ix + mx); node.iy = limit(node.iy + my);
        node.ox = limit(node.ox + mx); node.oy = limit(node.oy + my);
    });
}
