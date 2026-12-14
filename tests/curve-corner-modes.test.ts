import { describe, expect, it } from 'vitest';
import '../src/state';
import { curvePathD } from '../src/model';
import type { Curve } from '../src/types';

const square = (cornerMode: NonNullable<Curve['nodes'][number]['cornerMode']>): Curve => ({
    nodes: [
        {x:0,y:0,ix:0,iy:0,ox:0,oy:0,t:'cusp'},
        {x:1,y:0,ix:1,iy:0,ox:1,oy:0,t:'cusp',radius:.1,cornerMode},
        {x:1,y:1,ix:1,iy:1,ox:1,oy:1,t:'cusp'},
        {x:0,y:1,ix:0,iy:1,ox:0,oy:1,t:'cusp'}
    ], closed:true, filled:true, strokeOn:true
});

describe('curve corner geometry', () => {
    it('builds a circular arc for fillet corners', () => {
        expect(curvePathD(square('fillet'),100,100)).toMatch(/ A 10 10 0 0 [01] /);
    });
    it('reverses the arc sweep for scallop corners', () => {
        const fillet=curvePathD(square('fillet'),100,100), scallop=curvePathD(square('scallop'),100,100);
        expect(scallop).toMatch(/ A 10 10 0 0 [01] /);
        expect(scallop).not.toBe(fillet);
    });
    it('uses a straight segment for chamfer corners', () => {
        const d=curvePathD(square('chamfer'),100,100);
        expect(d).not.toContain(' A ');
        expect(d).toContain('L 90 0 L 100 10');
    });
});
