export interface PDFImagePage { jpegDataURL: string; w: number; h: number; }
export function buildPDF(jpegDataURL: string, w: number, h: number): Blob { return buildPDFDocument([{jpegDataURL,w,h}]); }
export function buildPDFDocument(pages: PDFImagePage[]): Blob {
    if (!pages.length) throw new Error('PDF 至少需要一个页面');
    const images=pages.map(page=>{if(!/^data:image\/jpeg;base64,/.test(page.jpegDataURL)||!Number.isFinite(page.w)||!Number.isFinite(page.h)||page.w<=0||page.h<=0)throw new Error('PDF 图片编码失败');const b=page.jpegDataURL.split(',')[1]||'';if(!b)throw new Error('PDF 图片编码失败');const s=atob(b),bytes=new Uint8Array(s.length);for(let i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);return{...page,bytes};});
    const enc=new TextEncoder(),chunks:Uint8Array<ArrayBuffer>[]=[],offsets=Array(3+images.length*3).fill(0) as number[];let length=0;
    const push=(v:string|Uint8Array<ArrayBuffer>):void=>{const b=typeof v==='string'?enc.encode(v):v;chunks.push(b);length+=b.length;};
    push('%PDF-1.4\n');const kids=images.map((_,i)=>`${3+i*3} 0 R`).join(' '),objects=[`<< /Type /Catalog /Pages 2 0 R >>`,`<< /Type /Pages /Kids [${kids}] /Count ${images.length} >>`];
    images.forEach((p,i)=>{const id=3+i*3,name=`Im${i}`,content=`q\n${p.w} 0 0 ${p.h} 0 0 cm\n/${name} Do\nQ\n`;objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Resources << /XObject << /${name} ${id+2} 0 R >> >> /Contents ${id+1} 0 R >>`);objects.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);objects.push(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);});
    objects.forEach((o,i)=>{const id=i+1;offsets[id]=length;push(`${id} 0 obj\n${o}`);if(id>=5&&id%3===2){push(images[Math.floor((id-5)/3)].bytes);push('\nendstream\nendobj\n');}else push('\nendobj\n');});
    const start=length;let xref=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`;for(let i=1;i<offsets.length;i++)xref+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';push(xref);push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);return new Blob(chunks,{type:'application/pdf'});
}
