export type ExtractedPdfPage = { page_number: number; text: string }

type PdfDocument = {
  numPages: number
  getPage: (pageNumber: number) => Promise<{
    getTextContent: () => Promise<{ items: unknown[] }>
  }>
}

export async function extractPagesFromDocument(
  document: PdfDocument,
  onProgress: (completed: number, total: number) => void = () => undefined,
): Promise<ExtractedPdfPage[]> {
  const pages: ExtractedPdfPage[] = []
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber)
    const content = await page.getTextContent()
    const text = content.items.flatMap((item) => {
      if (typeof item !== 'object' || item === null || !('str' in item) || typeof item.str !== 'string') return []
      return [item.str]
    }).join(' ').replace(/\s+/g, ' ').trim()
    pages.push({ page_number: pageNumber, text })
    onProgress(pageNumber, document.numPages)
  }
  return pages
}

export async function extractPdfPages(
  file: File,
  onProgress?: (completed: number, total: number) => void,
): Promise<ExtractedPdfPage[]> {
  if (file.type !== 'application/pdf' || !file.name.toLowerCase().endsWith('.pdf')) {
    throw new Error('Choose a PDF document.')
  }

  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
  const document = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  return extractPagesFromDocument(document, onProgress)
}

export function hasExtractableText(pages: ExtractedPdfPage[]): boolean {
  return pages.some((page) => page.text.trim().length > 0)
}
