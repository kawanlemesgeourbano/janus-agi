import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Span = { x: number; width: number; text: string };
type Line = { y: number; spans: Span[] };

function joinSpans(spans: Span[]): string {
  const ordered = [...spans].sort((a, b) => a.x - b.x);
  let out = '';
  let prevEnd = -Infinity;
  for (const span of ordered) {
    const chunk = span.text.replace(/\s+/g, ' ');
    if (!chunk.trim()) continue;
    if (!out) {
      out = chunk.trimStart();
    } else {
      const gap = span.x - prevEnd;
      const needsSpace =
        gap > 1.8 &&
        !out.endsWith(' ') &&
        !chunk.startsWith(' ') &&
        !/^[,.;:!?%)²³]/.test(chunk) &&
        !/[(]$/.test(out);
      out += (needsSpace ? ' ' : '') + chunk;
    }
    prevEnd = Math.max(prevEnd, span.x + Math.max(0, span.width));
  }
  return out
    .normalize('NFC')
    .replace(/[\u00A0]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\bm\s+²/gi, 'm²')
    .replace(/\b(\d)\s+(\d)%/g, '$1$2%')
    .trim();
}

export async function readPdfDocument(file: File): Promise<{ pages: string[]; title: string }> {
  if (file.size > 20 * 1024 * 1024) throw Error('Escolha um PDF de até 20 MB.');
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true });
  try {
    const doc = await task.promise;
    if (doc.numPages > 100) throw Error('Escolha um documento com até 100 páginas.');
    let metaTitle = '';
    try {
      const meta = await doc.getMetadata();
      const rawTitle = (meta?.info as Record<string, unknown> | undefined)?.Title;
      if (typeof rawTitle === 'string') {
        metaTitle = rawTitle.normalize('NFC').trim();
      }
    } catch {
      /* Optional metadata */
    }
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const lines: Line[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const y = item.transform[5];
        const x = item.transform[4];
        const width = typeof item.width === 'number' ? item.width : 0;
        let line = lines.find((l) => Math.abs(l.y - y) < 3.2);
        if (!line) {
          line = { y, spans: [] };
          lines.push(line);
        }
        line.spans.push({ x, width, text: item.str });
      }
      pages.push(
        lines
          .sort((a, b) => b.y - a.y)
          .map((l) => joinSpans(l.spans))
          .filter(Boolean)
          .join('\n')
      );
    }
    if (pages.join('').trim().length < 30) {
      throw Error('Este PDF não contém texto extraível. Use uma versão com OCR ou cadastre os textos manualmente.');
    }
    return { pages, title: metaTitle };
  } finally {
    await task.destroy();
  }
}

export async function readPdf(file: File): Promise<string[]> {
  const { pages } = await readPdfDocument(file);
  return pages;
}
