import { describe, expect, it } from 'vitest';
import '../src/state';
import { combineVectorShapes } from '../src/vector-boolean';
import { makeEl } from './element-fixture';

describe('editable vector boolean geometry', () => {
    it('returns a closed editable curve for union', () => {
        const a=makeEl('a','rect',0,0,100,100), b=makeEl('b','rect',50,0,100,100); b.zIndex=2;
        const [result]=combineVectorShapes('union',[a,b]);
        expect(result.type).toBe('curve');
        expect(result.curve?.closed).toBe(true);
        expect(result.curve?.nodes.length).toBeGreaterThanOrEqual(4);
        expect(result).toMatchObject({x:0,w:150,y:0,h:100});
    });
    it('preserves hole contours for even-odd rendering', () => {
        const a=makeEl('a','rect',0,0,100,100), b=makeEl('b','rect',25,25,50,50); b.zIndex=2;
        const [result]=combineVectorShapes('xor',[a,b]);
        expect(result.curve?.subpaths?.length).toBeGreaterThan(0);
    });
});
