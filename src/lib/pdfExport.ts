import type { AnswerRecord } from '../types';

export interface QaPdfSection {
  index: number;
  question: string;
  metaLine: string;
  answer: string;
  sources: string[];
  status: AnswerRecord['status'];
}

export interface QaPdfDocumentData {
  title: string;
  subtitle: string;
  summaryLine: string;
  sections: QaPdfSection[];
}

/**
 * Replaces smart punctuation and unsupported glyphs with safe ASCII equivalents
 * for built-in PDF Helvetica fonts so downloaded text never garbles.
 */
export function sanitizePdfText(raw: string): string {
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00B7/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA1-\xFF]/g, '')
    .trim();
}

function formatProviderLabel(provider: AnswerRecord['providerUsed']): string {
  if (provider === 'gemini') return 'Google Gemini';
  if (provider === 'groq') return 'Groq';
  if (provider === 'ollama') return 'Local Ollama';
  return 'Extractive quotes';
}

function formatStatusLabel(status: AnswerRecord['status']): string {
  if (status === 'grounded') return 'Grounded with citations';
  if (status === 'extractive') return 'Quoted directly from notes';
  if (status === 'ungrounded') return 'Ungrounded';
  return 'Refused (insufficient match)';
}

function formatDateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Builds structured, sanitized Q&A sections for PDF export.
 * Ordered oldest-to-newest so the study sheet reads chronologically.
 */
export function buildQaPdfData(
  records: AnswerRecord[],
  exportedAtIso: string = new Date().toISOString(),
): QaPdfDocumentData {
  const chronological = [...records].reverse();
  let citedCount = 0;
  let refusedCount = 0;

  for (const r of chronological) {
    if (r.status === 'refused') refusedCount++;
    else citedCount++;
  }

  const sections: QaPdfSection[] = chronological.map((record, idx) => {
    const metaParts = [
      formatStatusLabel(record.status),
      formatProviderLabel(record.providerUsed),
      `cutoff ${record.thresholdUsed.toFixed(2)}`,
    ];
    if (typeof record.latencyMs === 'number') {
      metaParts.push(`${record.latencyMs} ms`);
    }
    metaParts.push(formatDateLabel(record.createdAt));

    const sources = record.citations.map((c, cIdx) => {
      const num = c.citationIndex ?? cIdx + 1;
      return sanitizePdfText(
        `[${num}] ${c.docTitle} (page ${c.pageNumber}, score ${c.score.toFixed(2)})`,
      );
    });

    return {
      index: idx + 1,
      question: sanitizePdfText(record.question),
      metaLine: sanitizePdfText(metaParts.join(' | ')),
      answer: sanitizePdfText(record.answer),
      sources,
      status: record.status,
    };
  });

  const exportDate = formatDateLabel(exportedAtIso);
  const countWord = chronological.length === 1 ? 'question' : 'questions';

  return {
    title: 'StudySage - Questions & Answers',
    subtitle: sanitizePdfText(`Exported ${exportDate} | ${chronological.length} ${countWord}`),
    summaryLine: sanitizePdfText(
      `Answered with notes: ${citedCount} | Refused honestly: ${refusedCount}`,
    ),
    sections,
  };
}

/**
 * Generates and triggers download of a clean, paginated A4 PDF containing
 * all questions and answers asked by the user.
 */
export async function downloadQaHistoryPdf(
  records: AnswerRecord[],
  filename = 'studysage-qa-history.pdf',
): Promise<void> {
  if (records.length === 0) return;

  const { jsPDF } = await import('jspdf');
  const data = buildQaPdfData(records);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const marginTop = 18;
  const marginBottom = 18;
  const contentWidth = pageWidth - marginX * 2;
  const maxY = pageHeight - marginBottom;

  let y = marginTop;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > maxY) {
      doc.addPage();
      y = marginTop;
    }
  };

  // Document header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 92, 82); // Spruce #0F5C52
  doc.text(data.title, marginX, y);
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(75, 85, 99);
  doc.text(data.subtitle, marginX, y);
  y += 5;
  doc.text(data.summaryLine, marginX, y);
  y += 4;

  doc.setDrawColor(209, 213, 219);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 8;

  // Render each Q&A entry
  for (const section of data.sections) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    const qLines: string[] = doc.splitTextToSize(
      `Q${section.index}. ${section.question}`,
      contentWidth,
    );
    const qHeight = qLines.length * 5.2;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const aLines: string[] = doc.splitTextToSize(section.answer, contentWidth);

    // Ensure question + meta + at least first 2 lines of answer stay together
    ensureSpace(qHeight + 16);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(17, 24, 39); // Ink #111827
    doc.text(qLines, marginX, y);
    y += qHeight + 1;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    if (section.status === 'refused') {
      doc.setTextColor(153, 27, 27);
    } else if (section.status === 'grounded') {
      doc.setTextColor(6, 95, 70);
    } else {
      doc.setTextColor(15, 92, 82);
    }
    doc.text(section.metaLine, marginX, y);
    y += 5.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(55, 65, 81);
    for (const line of aLines) {
      ensureSpace(5);
      doc.text(line, marginX, y);
      y += 4.8;
    }

    if (section.sources.length > 0) {
      y += 2;
      ensureSpace(6);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(107, 114, 128);
      doc.text('Sources:', marginX, y);
      y += 4;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      for (const src of section.sources) {
        const srcLines: string[] = doc.splitTextToSize(src, contentWidth - 4);
        for (const sLine of srcLines) {
          ensureSpace(4.2);
          doc.text(sLine, marginX + 2, y);
          y += 3.9;
        }
      }
    }

    y += 4;
    if (section.index < data.sections.length) {
      ensureSpace(5);
      doc.setDrawColor(229, 231, 235);
      doc.setLineWidth(0.25);
      doc.line(marginX, y, pageWidth - marginX, y);
      y += 7;
    }
  }

  // Footer with page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(`StudySage | Page ${p} of ${totalPages}`, marginX, pageHeight - 9);
  }

  doc.save(filename);
}

export interface EnhancedPdfBlock {
  kind: 'h1' | 'h2' | 'bullet' | 'paragraph';
  text: string;
}

export function parseEnhancedPdfBlocks(rawBody: string): EnhancedPdfBlock[] {
  const lines = rawBody.replace(/\r\n/g, '\n').split('\n');
  const blocks: EnhancedPdfBlock[] = [];
  let paraBuf: string[] = [];

  const flushParagraph = () => {
    if (paraBuf.length === 0) return;
    const joined = sanitizePdfText(paraBuf.join(' ').replace(/\*\*(.+?)\*\*/g, '$1'));
    if (joined) blocks.push({ kind: 'paragraph', text: joined });
    paraBuf = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      continue;
    }
    if (/^#{1}\s+/.test(line)) {
      flushParagraph();
      const text = sanitizePdfText(line.replace(/^#\s+/, '').replace(/\*\*(.+?)\*\*/g, '$1'));
      if (text) blocks.push({ kind: 'h1', text });
      continue;
    }
    if (/^#{2,6}\s+/.test(line)) {
      flushParagraph();
      const text = sanitizePdfText(line.replace(/^#{2,6}\s+/, '').replace(/\*\*(.+?)\*\*/g, '$1'));
      if (text) blocks.push({ kind: 'h2', text });
      continue;
    }
    if (/^[-*•]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      flushParagraph();
      const cleaned = line
        .replace(/^[-*•]\s+/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1');
      const text = sanitizePdfText(cleaned);
      if (text) blocks.push({ kind: 'bullet', text });
      continue;
    }
    paraBuf.push(line);
  }
  flushParagraph();
  return blocks;
}

export async function downloadEnhancedPdf(params: {
  title: string;
  summary?: string;
  bodyText: string;
  filename?: string;
}): Promise<void> {
  const blocks = parseEnhancedPdfBlocks(params.bodyText);
  if (blocks.length === 0) return;

  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const marginTop = 18;
  const marginBottom = 18;
  const contentWidth = pageWidth - marginX * 2;
  const maxY = pageHeight - marginBottom;

  let y = marginTop;
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > maxY) {
      doc.addPage();
      y = marginTop;
    }
  };

  const cleanTitle = sanitizePdfText(params.title || 'Enhanced Study Notes');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17.5);
  doc.setTextColor(15, 92, 82);
  const titleLines: string[] = doc.splitTextToSize(cleanTitle, contentWidth);
  doc.text(titleLines, marginX, y);
  y += titleLines.length * 6.8 + 1;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 112, 130);
  doc.text(
    sanitizePdfText(`StudySage AI-Enhanced PDF | ${formatDateLabel(new Date().toISOString())}`),
    marginX,
    y,
  );
  y += 5;

  const cleanSummary = params.summary ? sanitizePdfText(params.summary) : '';
  if (cleanSummary) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(55, 65, 81);
    const sumLines: string[] = doc.splitTextToSize(cleanSummary, contentWidth);
    doc.text(sumLines, marginX, y);
    y += sumLines.length * 4.5 + 2;
  }

  doc.setDrawColor(209, 213, 219);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 7;

  for (const block of blocks) {
    if (block.kind === 'h1' || block.kind === 'h2') {
      y += 2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(block.kind === 'h1' ? 13 : 11.5);
      doc.setTextColor(17, 24, 39);
      const hLines: string[] = doc.splitTextToSize(block.text, contentWidth);
      ensureSpace(hLines.length * 5.6 + 6);
      doc.text(hLines, marginX, y);
      y += hLines.length * 5.4 + 2.5;
    } else if (block.kind === 'bullet') {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(55, 65, 81);
      const bLines: string[] = doc.splitTextToSize(`- ${block.text}`, contentWidth - 4);
      for (const bLine of bLines) {
        ensureSpace(5);
        doc.text(bLine, marginX + 3, y);
        y += 4.7;
      }
      y += 1.2;
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(55, 65, 81);
      const pLines: string[] = doc.splitTextToSize(block.text, contentWidth);
      for (const pLine of pLines) {
        ensureSpace(5);
        doc.text(pLine, marginX, y);
        y += 4.8;
      }
      y += 2.6;
    }
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(`StudySage | Page ${p} of ${totalPages}`, marginX, pageHeight - 9);
  }

  const slug =
    cleanTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'enhanced-notes';
  doc.save(params.filename ?? `${slug}-enhanced.pdf`);
}
