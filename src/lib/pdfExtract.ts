import type { DocumentPage } from '../types';

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_PDF_PAGES = 60;

export interface PdfExtractionResult {
  pages: DocumentPage[];
  totalPagesInFile: number;
  truncated: boolean;
}

/**
 * Extracts text per page directly in the browser using open-source pdfjs-dist.
 * Detects scanned/image-only PDFs with no text layer and throws a plain message.
 */
export async function extractPdfPages(file: File): Promise<PdfExtractionResult> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error('PDF exceeds the 10 MB browser preview limit. Split the file or paste key sections.');
  }

  const [pdfjs, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
  });

  const pdf = await loadingTask.promise;
  const totalPagesInFile = pdf.numPages;
  const pagesToRead = Math.min(totalPagesInFile, MAX_PDF_PAGES);
  const pages: DocumentPage[] = [];

  for (let p = 1; p <= pagesToRead; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (lines.length > 0) {
      pages.push({ pageNumber: p, text: lines });
    }
  }

  if (pages.length === 0) {
    throw new Error(
      'This PDF has no selectable text layer (it may be scanned images). StudySage does not run OCR, so upload a text-based PDF or paste notes manually.',
    );
  }

  return {
    pages,
    totalPagesInFile,
    truncated: totalPagesInFile > MAX_PDF_PAGES,
  };
}
