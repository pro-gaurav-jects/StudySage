import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import JSZip from 'jszip';
import {
  detectOfficeFormat,
  extractDocLegacyPagesFromBuffer,
  extractDocxPagesFromBuffer,
  extractPptxPagesFromBuffer,
} from './officeExtract';

describe('officeExtract', () => {
  it('detects .docx, .doc, and .pptx extensions case-insensitively', () => {
    assert.equal(detectOfficeFormat('Lecture_01.DOCX'), 'docx');
    assert.equal(detectOfficeFormat('Syllabus.doc'), 'doc');
    assert.equal(detectOfficeFormat('Slides.pptx'), 'pptx');
    assert.equal(detectOfficeFormat('notes.pdf'), null);
  });

  it('extracts paragraphs, skips deleted revisions, and preserves page breaks from .docx', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Operating Systems: Virtual Memory &amp; Paging.</w:t></w:r></w:p>
          <w:p>
            <w:r><w:t>Page tables map virtual addresses</w:t></w:r>
            <w:del><w:r><w:delText>obsolete text</w:delText></w:r></w:del>
            <w:r><w:t> to physical frames.</w:t></w:r>
            <w:r><w:br w:type="page"/></w:r>
          </w:p>
          <w:p><w:r><w:t>TLB caches recent translations for fast lookup.</w:t></w:r></w:p>
        </w:body>
      </w:document>`,
    );

    const buf = await zip.generateAsync({ type: 'uint8array' });
    const res = await extractDocxPagesFromBuffer(buf);

    assert.equal(res.pages.length, 2);
    assert.match(res.pages[0].text, /Virtual Memory & Paging/);
    assert.ok(!res.pages[0].text.includes('obsolete text'));
    assert.match(res.pages[1].text, /TLB caches recent translations/);
  });

  it('extracts slides in numeric order and appends speaker notes from .pptx', async () => {
    const zip = new JSZip();
    const makeSlide = (title: string) =>
      `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree><p:sp><p:txBody>
          <a:p><a:r><a:t>${title}</a:t></a:r></a:p>
        </p:txBody></p:sp></p:spTree></p:cSld>
      </p:sld>`;

    zip.file('ppt/slides/slide1.xml', makeSlide('Slide 1: CAP Theorem'));
    zip.file('ppt/slides/slide2.xml', makeSlide('Slide 2: Consistency vs Availability'));
    zip.file('ppt/slides/slide10.xml', makeSlide('Slide 10: Paxos & Raft Summary'));
    zip.file(
      'ppt/slides/_rels/slide2.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide2.xml"/>
      </Relationships>`,
    );
    zip.file(
      'ppt/notesSlides/notesSlide2.xml',
      `<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree><p:sp><p:txBody>
          <a:p><a:r><a:t>Remember partition tolerance is mandatory in distributed networks.</a:t></a:r></a:p>
        </p:txBody></p:sp></p:spTree></p:cSld>
      </p:notes>`,
    );

    const buf = await zip.generateAsync({ type: 'uint8array' });
    const res = await extractPptxPagesFromBuffer(buf, 'Distributed Systems');

    assert.equal(res.pages.length, 3);
    assert.match(res.pages[0].text, /CAP Theorem/);
    assert.match(res.pages[1].text, /Consistency vs Availability/);
    assert.match(res.pages[1].text, /Speaker notes/);
    assert.match(res.pages[1].text, /partition tolerance is mandatory/);
    assert.match(res.pages[2].text, /Slide 10: Paxos & Raft Summary/);
  });

  it('extracts readable text from RTF-formatted .doc files', async () => {
    const rtf =
      '{\\rtf1\\ansi{\\fonttbl{\\f0 Calibri;}}\\pard Neural networks learn layered representations through backpropagation.\\par Gradient descent updates weights iteratively.}';
    const bytes = new TextEncoder().encode(rtf);
    const res = await extractDocLegacyPagesFromBuffer(bytes);

    assert.equal(res.pages.length, 1);
    assert.match(res.pages[0].text, /Neural networks learn layered representations/);
    assert.match(res.pages[0].text, /Gradient descent updates weights iteratively/);
  });
});
