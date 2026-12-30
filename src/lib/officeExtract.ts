import JSZip from 'jszip';
import type { DocumentPage } from '../types';

export const MAX_OFFICE_BYTES = 25 * 1024 * 1024; // 25 MB (parsed in browser)
export const MAX_OFFICE_PAGES = 150;
const WORDS_PER_LOGICAL_PAGE = 350;

export type OfficeFormat = 'docx' | 'doc' | 'pptx';

export interface OfficeExtractionResult {
  pages: DocumentPage[];
  totalPagesInFile: number;
  truncated: boolean;
  format: OfficeFormat;
  kindLabel: 'Word document' | 'PowerPoint presentation';
}

export function detectOfficeFormat(filename: string): OfficeFormat | null {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.doc')) return 'doc';
  if (lower.endsWith('.pptx')) return 'pptx';
  return null;
}

export function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

function splitLongTextIntoPages(text: string, maxWords = WORDS_PER_LOGICAL_PAGE): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return [];

  const pages: string[] = [];
  let bucket: string[] = [];
  let words = 0;

  for (const para of paragraphs) {
    const paraWords = para.split(/\s+/).filter(Boolean).length;
    if (bucket.length > 0 && words + paraWords > maxWords) {
      pages.push(bucket.join('\n\n'));
      bucket = [para];
      words = paraWords;
    } else {
      bucket.push(para);
      words += paraWords;
    }
  }
  if (bucket.length > 0) {
    pages.push(bucket.join('\n\n'));
  }
  return pages;
}

function extractWordXmlSectionParagraphs(xml: string): {
  segments: string[][];
} {
  // Strip tracked-deletion blocks so deleted drafts do not pollute study notes
  const withoutDeletions = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, '');
  const segments: string[][] = [[]];
  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(withoutDeletions)) !== null) {
    const inner = pMatch[1];
    const hasExplicitPageBreak =
      /<w:br\b[^>]*w:type="page"[^>]*\/?>/.test(inner) ||
      /<w:lastRenderedPageBreak\b[^>]*\/?>/.test(inner);

    const tokenRegex =
      /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/?>|<w:br\b([^>]*)\/?>/g;
    let tMatch: RegExpExecArray | null;
    let line = '';

    while ((tMatch = tokenRegex.exec(inner)) !== null) {
      if (tMatch[1] !== undefined) {
        line += decodeXmlEntities(tMatch[1]);
      } else if (tMatch[0].startsWith('<w:tab')) {
        line += ' ';
      } else if (tMatch[0].startsWith('<w:br')) {
        const attrs = tMatch[2] ?? '';
        if (!/w:type="page"/.test(attrs)) {
          line += '\n';
        }
      }
    }

    const cleaned = line
      .split('\n')
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');

    if (cleaned) {
      segments[segments.length - 1].push(cleaned);
    }

    if (hasExplicitPageBreak && segments[segments.length - 1].length > 0) {
      segments.push([]);
    }
  }

  return { segments };
}

export async function extractDocxPagesFromBuffer(
  buffer: ArrayBuffer | Uint8Array,
): Promise<{ pages: DocumentPage[]; totalPagesInFile: number; truncated: boolean }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Could not open this .docx file. Make sure it is a valid Word (.docx) document.');
  }

  const docEntry = zip.file('word/document.xml');
  if (!docEntry) {
    throw new Error('This .docx archive is missing word/document.xml.');
  }

  const docXml = await docEntry.async('string');
  const { segments } = extractWordXmlSectionParagraphs(docXml);

  const extraParagraphs: string[] = [];
  for (const extraPath of ['word/footnotes.xml', 'word/endnotes.xml']) {
    const extraFile = zip.file(extraPath);
    if (!extraFile) continue;
    const extraXml = await extraFile.async('string');
    const extraParsed = extractWordXmlSectionParagraphs(extraXml);
    for (const seg of extraParsed.segments) {
      for (const p of seg) {
        if (p.length >= 4) extraParagraphs.push(p);
      }
    }
  }

  const rawPageTexts: string[] = [];
  for (const seg of segments) {
    const combined = seg.join('\n\n').trim();
    if (!combined) continue;
    const wordCount = combined.split(/\s+/).filter(Boolean).length;
    if (wordCount > WORDS_PER_LOGICAL_PAGE + 90) {
      rawPageTexts.push(...splitLongTextIntoPages(combined, WORDS_PER_LOGICAL_PAGE));
    } else {
      rawPageTexts.push(combined);
    }
  }

  if (extraParagraphs.length > 0) {
    const notesBlock = `[Notes]\n${extraParagraphs.join('\n\n')}`;
    if (rawPageTexts.length > 0) {
      rawPageTexts[rawPageTexts.length - 1] = `${rawPageTexts[rawPageTexts.length - 1]}\n\n${notesBlock}`;
    } else {
      rawPageTexts.push(notesBlock);
    }
  }

  if (rawPageTexts.length === 0) {
    throw new Error('No readable text was found inside this Word document.');
  }

  const totalPagesInFile = rawPageTexts.length;
  const truncated = totalPagesInFile > MAX_OFFICE_PAGES;
  const pages: DocumentPage[] = rawPageTexts.slice(0, MAX_OFFICE_PAGES).map((text, idx) => ({
    pageNumber: idx + 1,
    text,
  }));

  return { pages, totalPagesInFile, truncated };
}

function extractDrawingMlParagraphs(xml: string): string {
  const paragraphs: string[] = [];
  const pRegex = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(xml)) !== null) {
    const inner = pMatch[1];
    const tokenRegex = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/?>/g;
    let tMatch: RegExpExecArray | null;
    let line = '';

    while ((tMatch = tokenRegex.exec(inner)) !== null) {
      if (tMatch[1] !== undefined) {
        line += decodeXmlEntities(tMatch[1]);
      } else {
        line += '\n';
      }
    }

    const cleaned = line
      .split('\n')
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');

    if (cleaned) {
      paragraphs.push(cleaned);
    }
  }

  return paragraphs.join('\n');
}

export async function extractPptxPagesFromBuffer(
  buffer: ArrayBuffer | Uint8Array,
  title = 'Presentation',
): Promise<{ pages: DocumentPage[]; totalPagesInFile: number; truncated: boolean }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Could not open this .pptx file. Make sure it is a valid PowerPoint (.pptx) presentation.');
  }

  const slideEntries = Object.keys(zip.files)
    .map((name) => {
      const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
      return m ? { name, slideNum: Number.parseInt(m[1], 10) } : null;
    })
    .filter((entry): entry is { name: string; slideNum: number } => entry !== null)
    .sort((a, b) => a.slideNum - b.slideNum);

  if (slideEntries.length === 0) {
    throw new Error('No slides were found inside this PowerPoint (.pptx) file.');
  }

  const totalPagesInFile = slideEntries.length;
  const truncated = totalPagesInFile > MAX_OFFICE_PAGES;
  const selectedSlides = slideEntries.slice(0, MAX_OFFICE_PAGES);

  const pages: DocumentPage[] = [];
  let nonEmptySlides = 0;

  for (let i = 0; i < selectedSlides.length; i++) {
    const entry = selectedSlides[i];
    const slideXml = (await zip.file(entry.name)?.async('string')) ?? '';
    const slideText = extractDrawingMlParagraphs(slideXml);

    // Check speaker notes linked from ppt/slides/_rels/slide{N}.xml.rels
    let speakerNotes = '';
    const relsFile = zip.file(`ppt/slides/_rels/slide${entry.slideNum}.xml.rels`);
    if (relsFile) {
      const relsXml = await relsFile.async('string');
      const noteMatch = /Target="([^"]*notesSlides\/notesSlide\d+\.xml)"/.exec(relsXml);
      if (noteMatch) {
        const normalizedTarget = noteMatch[1]
          .replace(/^(\.\.\/)+/, 'ppt/')
          .replace(/^\/+/, '');
        const resolvedPath = normalizedTarget.startsWith('ppt/')
          ? normalizedTarget
          : `ppt/${normalizedTarget}`;
        const notesXml = await zip.file(resolvedPath)?.async('string');
        if (notesXml) {
          const rawNotes = extractDrawingMlParagraphs(notesXml)
            .split('\n')
            .filter((line) => line.trim() !== String(entry.slideNum))
            .join('\n')
            .trim();
          if (rawNotes) {
            speakerNotes = rawNotes;
          }
        }
      }
    }

    const parts: string[] = [];
    if (slideText) parts.push(slideText);
    if (speakerNotes) parts.push(`[Speaker notes]\n${speakerNotes}`);

    if (parts.length > 0) {
      nonEmptySlides++;
      pages.push({
        pageNumber: i + 1,
        text: `[Slide ${entry.slideNum}]\n${parts.join('\n\n')}`,
      });
    } else {
      pages.push({
        pageNumber: i + 1,
        text: `[Slide ${entry.slideNum} · Visual slide from "${title}"]`,
      });
    }
  }

  if (nonEmptySlides === 0) {
    throw new Error('No readable text or speaker notes were found in this PowerPoint file.');
  }

  return { pages, totalPagesInFile, truncated };
}

function stripRtfToText(rtf: string): string {
  // Remove header/metadata destinations and decode basic escapes cleanly
  let out = rtf
    .replace(/\{\\\*\\[^}]*\}/g, ' ')
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, ' ');
  out = out.replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
  out = out.replace(/\\u(-?\d+)\??/g, (_m, numStr: string) => {
    const code = Number.parseInt(numStr, 10);
    const unsigned = code < 0 ? code + 65536 : code;
    return Number.isFinite(unsigned) && unsigned > 0 ? String.fromCodePoint(unsigned) : '';
  });
  out = out
    .replace(/\\(?:par|line)\b\s?/g, '\n')
    .replace(/\\tab\b\s?/g, ' ')
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '');
  return out
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

function extractLegacyOleText(bytes: Uint8Array): string {
  // Extract readable UTF-16LE and ASCII prose runs while skipping Word binary metadata
  const candidates: string[] = [];

  // Pass 1: UTF-16LE runs (modern Word 97-2003 text storage)
  let current = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = bytes[i] | (bytes[i + 1] << 8);
    if (
      code === 0x0d ||
      code === 0x0a ||
      code === 0x09 ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0x00a0 && code <= 0x024f) ||
      code === 0x2013 ||
      code === 0x2014 ||
      code === 0x2018 ||
      code === 0x2019 ||
      code === 0x201c ||
      code === 0x201d
    ) {
      current += code === 0x0d ? '\n' : code === 0x09 ? ' ' : String.fromCharCode(code);
    } else {
      if (current.trim().length >= 24 && /[a-zA-Z]{3,}/.test(current)) {
        candidates.push(current.trim());
      }
      current = '';
    }
  }
  if (current.trim().length >= 24 && /[a-zA-Z]{3,}/.test(current)) {
    candidates.push(current.trim());
  }

  // Pass 2: Fallback 8-bit ASCII/Latin-1 prose runs if UTF-16LE yielded very little
  if (candidates.join(' ').length < 60) {
    let ascii = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b === 0x0d || b === 0x0a || b === 0x09 || (b >= 0x20 && b <= 0x7e)) {
        ascii += b === 0x0d ? '\n' : b === 0x09 ? ' ' : String.fromCharCode(b);
      } else {
        if (ascii.trim().length >= 30 && /[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(ascii)) {
          candidates.push(ascii.trim());
        }
        ascii = '';
      }
    }
    if (ascii.trim().length >= 30 && /[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(ascii)) {
      candidates.push(ascii.trim());
    }
  }

  const oleNoise =
    /^(?:Root Entry|WordDocument|SummaryInformation|DocumentSummaryInformation|1Table|0Table|CompObj|MsoDataStore|Microsoft Word|Normal\.dotm?|Times New Roman|Calibri|Cambria|Arial|Heading \d+)$/i;

  const cleaned = candidates
    .flatMap((block) => block.split(/\n+/))
    .map((line) => line.replace(/[\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 16 && !oleNoise.test(line) && /[a-zA-Z]{3,}/.test(line));

  return cleaned.join('\n\n');
}

export async function extractDocLegacyPagesFromBuffer(
  buffer: ArrayBuffer | Uint8Array,
): Promise<{ pages: DocumentPage[]; totalPagesInFile: number; truncated: boolean }> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  // Some ".doc" files are actually .docx ZIP files renamed with a .doc extension
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return extractDocxPagesFromBuffer(bytes);
  }

  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 256)).trimStart();
  let plainText = '';

  if (head.startsWith('{\\rtf')) {
    const full = new TextDecoder('latin1').decode(bytes);
    plainText = stripRtfToText(full);
  } else if (/^<(?:!doctype|html|\?xml)/i.test(head)) {
    const full = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    plainText = decodeXmlEntities(
      full
        .replace(/<(?:script|style)\b[\s\S]*?<\/(?:script|style)>/gi, ' ')
        .replace(/<\/?(?:p|div|li|tr|h[1-6]|br)\b[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, ' '),
    )
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n\n');
  } else if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    plainText = extractLegacyOleText(bytes);
  } else {
    plainText = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes)
      .replace(/\r\n?/g, '\n')
      .trim();
  }

  if (plainText.trim().length < 20) {
    throw new Error(
      'Could not extract readable text from this legacy .doc file. Save it as .docx or .pdf and upload again.',
    );
  }

  const splitPages = splitLongTextIntoPages(plainText, WORDS_PER_LOGICAL_PAGE);
  const totalPagesInFile = splitPages.length;
  const truncated = totalPagesInFile > MAX_OFFICE_PAGES;
  const pages: DocumentPage[] = splitPages.slice(0, MAX_OFFICE_PAGES).map((text, idx) => ({
    pageNumber: idx + 1,
    text,
  }));

  return { pages, totalPagesInFile, truncated };
}

export async function extractOfficePages(file: File): Promise<OfficeExtractionResult> {
  if (file.size > MAX_OFFICE_BYTES) {
    throw new Error('File exceeds the 25 MB limit. Split the file or upload a smaller copy.');
  }

  const format = detectOfficeFormat(file.name);
  if (!format) {
    throw new Error('Unsupported document format.');
  }

  const buffer = await file.arrayBuffer();
  const title = file.name.replace(/\.(docx?|pptx)$/i, '').replace(/[-_]+/g, ' ').trim() || 'Document';

  if (format === 'docx') {
    const res = await extractDocxPagesFromBuffer(buffer);
    return { ...res, format, kindLabel: 'Word document' };
  }
  if (format === 'doc') {
    const res = await extractDocLegacyPagesFromBuffer(buffer);
    return { ...res, format, kindLabel: 'Word document' };
  }

  const res = await extractPptxPagesFromBuffer(buffer, title);
  return { ...res, format, kindLabel: 'PowerPoint presentation' };
}
