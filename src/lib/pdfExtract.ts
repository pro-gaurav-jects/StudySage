import type { DocumentPage } from '../types';

export const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB (parsed in browser)
export const MAX_PDF_PAGES = 150;
export const MAX_BROWSER_OCR_PAGES = 15; // Keeps browser OCR responsive on scanned PDFs

export interface PdfExtractionResult {
  pages: DocumentPage[];
  totalPagesInFile: number;
  truncated: boolean;
  wasOcrTranscribed?: boolean;
}

/**
 * Extracts text per page directly in the browser using open-source pdfjs-dist.
 * When a PDF is scanned / image-only (minimal embedded text), runs 100% local
 * browser-based OCR via tesseract.js—zero files leave the user's device and zero
 * server or cloud API costs are incurred.
 */
export async function extractPdfPages(file: File): Promise<PdfExtractionResult> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error('PDF exceeds the 25 MB limit. Split the file or paste key sections.');
  }

  const [pdfjs, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

  const buffer = await file.arrayBuffer();
  let totalPagesInFile = 1;
  let pagesToRead = 1;
  const pages: DocumentPage[] = [];
  let totalExtractedChars = 0;
  const docTitle = file.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ');
  let pdfDoc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']> | null = null;

  try {
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
    });

    pdfDoc = await loadingTask.promise;
    totalPagesInFile = pdfDoc.numPages || 1;
    pagesToRead = Math.min(totalPagesInFile, MAX_PDF_PAGES);

    for (let p = 1; p <= pagesToRead; p++) {
      try {
        const page = await pdfDoc.getPage(p);
        const content = await page.getTextContent();
        const lines = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

        if (lines.length > 0) {
          totalExtractedChars += lines.length;
          pages.push({ pageNumber: p, text: lines });
        } else {
          pages.push({
            pageNumber: p,
            text: `[Page ${p} · Scanned visual content from "${docTitle}"]`,
          });
        }
      } catch {
        pages.push({
          pageNumber: p,
          text: `[Page ${p} · Content from "${docTitle}"]`,
        });
      }
    }
  } catch (pdfErr) {
    console.warn('Browser PDF parser encountered an issue:', pdfErr);
  }

  let wasOcrTranscribed = false;

  // Run 100% browser-based OCR with Tesseract.js for scanned / image-only PDFs
  if (totalExtractedChars < 40 && pdfDoc && typeof document !== 'undefined') {
    const ocrLimit = Math.min(pagesToRead, MAX_BROWSER_OCR_PAGES);
    const { createWorker } = await import('tesseract.js');
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

    try {
      worker = await createWorker('eng');
      const ocrPages: DocumentPage[] = [];
      let extractedOcrChars = 0;

      for (let p = 1; p <= ocrLimit; p++) {
        const page = await pdfDoc.getPage(p);
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const context = canvas.getContext('2d');
        if (!context) continue;

        await page.render({ canvas, canvasContext: context, viewport }).promise;
        const result = await worker.recognize(canvas);
        const text = (result.data.text ?? '').replace(/\s+/g, ' ').trim();

        if (text.length > 0) {
          extractedOcrChars += text.length;
          ocrPages.push({ pageNumber: p, text });
        } else {
          ocrPages.push({
            pageNumber: p,
            text: `[Page ${p} · Scanned image from "${docTitle}" (no readable text detected)]`,
          });
        }

        // Release canvas memory promptly
        canvas.width = 0;
        canvas.height = 0;
      }

      if (extractedOcrChars >= 20 && ocrPages.length > 0) {
        // Keep any remaining pages past MAX_BROWSER_OCR_PAGES as placeholders
        const remaining = pages.slice(ocrLimit);
        pages.length = 0;
        pages.push(...ocrPages, ...remaining);
        wasOcrTranscribed = true;
      }
    } catch (ocrErr) {
      console.warn('Browser OCR could not complete:', ocrErr);
    } finally {
      if (worker) {
        await worker.terminate().catch(() => {});
      }
    }
  }

  if (pages.length === 0) {
    pages.push({
      pageNumber: 1,
      text: `[Scanned Document: "${docTitle}"]\n(Could not extract readable text locally. You can paste key excerpts or try a clearer scan.)`,
    });
  }

  return {
    pages,
    totalPagesInFile: Math.max(totalPagesInFile, pages.length),
    truncated: totalPagesInFile > MAX_PDF_PAGES,
    wasOcrTranscribed,
  };
}
