import clipping from 'polygon-clipping';
import type { CanvasElement, CurveNode, Point } from './types';
import { elementLocalToWorld } from './geometry';
import { shapePoints } from './shapes';
import { curvePathD } from './model';

type Pair = [number, number];
type Ring = Pair[];
type MultiPolygon = Ring[][];

function pathRings(d: string): Ring[] {
    const tokens = d.match(/[MLCAZ]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) || [];
    const rings: Ring[] = [];
    let ring: Ring = [], i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = '';
    const num = (): number => Number(tokens[i++]);
    const add = (px: number, py: number): void => { x = px; y = py; ring.push([x, y]); };
    while (i < tokens.length) {
        if (/^[MLCAZ]$/i.test(tokens[i])) cmd = tokens[i++].toUpperCase();
        if (cmd === 'M') {
            x = num(); y = num(); sx = x; sy = y; ring = [[x, y]]; rings.push(ring); cmd = 'L';
        } else if (cmd === 'L') add(num(), num());
        else if (cmd === 'C') {
            const x0 = x, y0 = y, x1 = num(), y1 = num(), x2 = num(), y2 = num(), x3 = num(), y3 = num();
            for (let s = 1; s <= 16; s++) { const t = s / 16, m = 1 - t; add(m*m*m*x0+3*m*m*t*x1+3*m*t*t*x2+t*t*t*x3, m*m*m*y0+3*m*m*t*y1+3*m*t*t*y2+t*t*t*y3); }
        } else if (cmd === 'A') {
            const rx0 = num(), ry0 = num(), rot = num() * Math.PI / 180, large = num(), sweep = num(), ex = num(), ey = num();
            const rx = Math.abs(rx0), ry = Math.abs(ry0);
            if (rx < 1e-7 || ry < 1e-7 || (x === ex && y === ey)) { add(ex, ey); continue; }
            const cos = Math.cos(rot), sin = Math.sin(rot), dx = (x-ex)/2, dy = (y-ey)/2;
            const xp = cos*dx + sin*dy, yp = -sin*dx + cos*dy;
            const lam = xp*xp/(rx*rx)+yp*yp/(ry*ry), scale = lam > 1 ? Math.sqrt(lam) : 1;
            const arx = rx*scale, ary = ry*scale;
            const sign = large === sweep ? -1 : 1;
            const k = sign * Math.sqrt(Math.max(0, (arx*arx*ary*ary-arx*arx*yp*yp-ary*ary*xp*xp)/(arx*arx*yp*yp+ary*ary*xp*xp || 1)));
            const cxp = k*arx*yp/ary, cyp = -k*ary*xp/arx;
            const cx = cos*cxp-sin*cyp+(x+ex)/2, cy = sin*cxp+cos*cyp+(y+ey)/2;
            const angle = (ux: number, uy: number, vx: number, vy: number): number => Math.atan2(ux*vy-uy*vx, ux*vx+uy*vy);
            let a0 = angle(1, 0, (xp-cxp)/arx, (yp-cyp)/ary);
            let da = angle((xp-cxp)/arx, (yp-cyp)/ary, (-xp-cxp)/arx, (-yp-cyp)/ary);
            if (!sweep && da > 0) da -= Math.PI*2; if (sweep && da < 0) da += Math.PI*2;
            const steps = Math.max(2, Math.ceil(Math.abs(da)/(Math.PI/24)));
            for (let s=1;s<=steps;s++) { const a=a0+da*s/steps; add(cx+arx*cos*Math.cos(a)-ary*sin*Math.sin(a), cy+arx*sin*Math.cos(a)+ary*cos*Math.sin(a)); }
        } else if (cmd === 'Z') {
            if (ring.length && (x !== sx || y !== sy)) add(sx, sy);
            ring = []; cmd = '';
        } else break;
    }
    return rings.filter(r => r.length >= 4);
}

function elementRings(el: CanvasElement): Ring[] {
    if (el.type === 'curve' && el.curve?.closed) {
        return pathRings(curvePathD(el.curve, el.w, el.h)).map(r => r.map(([x,y]) => { const p=elementLocalToWorld(el,x,y); return [p.x,p.y] as Pair; }));
    }
    let pts: Point[];
    if (el.type === 'circle') {
        pts = Array.from({length:96},(_,i)=>({x:el.w/2+Math.cos(i*Math.PI/48)*el.w/2,y:el.h/2+Math.sin(i*Math.PI/48)*el.h/2}));
    } else if (el.type === 'rect') {
        const r = Math.min(el.borderRadius, el.w/2, el.h/2);
        if (r <= 0) pts = [{x:0,y:0},{x:el.w,y:0},{x:el.w,y:el.h},{x:0,y:el.h}];
        else pts = [[el.w-r, r, -Math.PI/2],[el.w-r,el.h-r,0],[r,el.h-r,Math.PI/2],[r,r,Math.PI]].flatMap(([cx,cy,a]) => Array.from({length:9},(_,i)=>{const t=a+i*Math.PI/16;return{x:cx+r*Math.cos(t),y:cy+r*Math.sin(t)}}));
    } else {
        const shape = shapePoints(el);
        if (!shape) throw new Error(`“${el.name}”暂不支持矢量布尔，请先转换为曲线`);
        pts = shape.map(([x,y])=>({x:x/100*el.w,y:y/100*el.h}));
    }
    const world = pts.map(p=>elementLocalToWorld(el,p.x,p.y));
    return [[...world.map(p=>[p.x,p.y] as Pair), [world[0].x,world[0].y]]];
}

export function combineVectorShapes(op: string, elements: CanvasElement[]): CanvasElement[] {
    const inputs: MultiPolygon[] = elements.map(el => [elementRings(el)]);
    const [first, ...rest] = inputs;
    const result = op === 'subtract' ? clipping.difference(first, ...rest)
        : op === 'intersect' ? clipping.intersection(first, ...rest)
        : op === 'xor' ? rest.reduce((a,b)=>clipping.xor(a,b), first)
        : op === 'subtractBack' ? rest.reduce((a,b)=>clipping.difference(b,a), first)
        : clipping.union(first, ...rest);
    if (!result.length) return [];
    const allRings = result.flatMap(poly=>poly);
    const pts = allRings.flatMap(ring=>ring.slice(0,-1));
    const minX=Math.min(...pts.map(p=>p[0])), maxX=Math.max(...pts.map(p=>p[0]));
    const minY=Math.min(...pts.map(p=>p[1])), maxY=Math.max(...pts.map(p=>p[1]));
    const w=Math.max(1,maxX-minX), h=Math.max(1,maxY-minY), base=elements[0];
    const nodesFor=(ring:Ring):CurveNode[]=>ring.slice(0,-1).map(([x,y])=>{const nx=(x-minX)/w,ny=(y-minY)/h;return{x:nx,y:ny,ix:nx,iy:ny,ox:nx,oy:ny,t:'cusp'};});
    const rings=result.flatMap(poly=>poly).filter(r=>r.length>=4);
    if (!rings.length) return [];
    return [{...base,id:`el_bool_${Date.now().toString(36)}`,type:'curve',x:minX,y:minY,w,h,rotation:0,skewX:0,skewY:0,flipX:false,flipY:false,pivotX:.5,pivotY:.5,zIndex:Math.max(...elements.map(e=>e.zIndex))+1,curve:{nodes:nodesFor(rings[0]),closed:true,filled:true,strokeOn:false,subpaths:rings.slice(1).map(r=>({nodes:nodesFor(r)}))},line:base.line,maskAssetId:null,image:null,name:'矢量布尔结果',groupId:null,clipId:null}];
}
