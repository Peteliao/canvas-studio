import { describe, expect, it } from 'vitest';
import '../src/state';
import { defaultModel, validateProject } from '../src/model';
import { buildPDFDocument } from '../src/pdf-core';

describe('document pages', () => {
    it('validates and preserves page-specific canvas and elements', () => {
        const model=defaultModel(), page=model.pages![0];
        const second={...page,id:'page_2',name:'反面',canvas:{...page.canvas,w:400},elements:[]};
        const loaded=validateProject({...model,pages:[page,second],activePageId:'page_2'});
        expect(loaded.activePageId).toBe('page_2');
        expect(loaded.pages?.map(p=>p.canvas.w)).toEqual([793.7,400]);
        expect(loaded.pages?.[1].elements).toEqual([]);
    });
    it('writes a PDF page tree for all rendered pages', async () => {
        const pdf=await buildPDFDocument([
            {jpegDataURL:'data:image/jpeg;base64,AA==',w:100,h:100},
            {jpegDataURL:'data:image/jpeg;base64,AA==',w:200,h:100}
        ]).text();
        expect(pdf).toContain('/Count 2');
        expect(pdf).toContain('/MediaBox [0 0 200 100]');
    });
});
