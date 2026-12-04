import { describe, expect, it, vi } from 'vitest'
import { extractPagesFromDocument, hasExtractableText } from '../../src/lib/pdf-extraction'

describe('PDF text extraction page boundaries', () => {
  it('retains individual page numbers and reports extraction progress', async () => {
    const progress = vi.fn()
    const document = {
      numPages: 2,
      getPage: vi.fn(async (pageNumber: number) => ({
        getTextContent: async () => ({
          items: pageNumber === 1
            ? [{ str: 'Supplier', hasEOL: true }, { str: 'certificate' }]
            : [{ str: 'Valid until 2030' }],
        }),
      })),
    }

    const pages = await extractPagesFromDocument(document, progress)

    expect(pages).toEqual([
      { page_number: 1, text: 'Supplier certificate' },
      { page_number: 2, text: 'Valid until 2030' },
    ])
    expect(progress).toHaveBeenNthCalledWith(1, 1, 2)
    expect(progress).toHaveBeenNthCalledWith(2, 2, 2)
    expect(hasExtractableText(pages)).toBe(true)
  })

  it('identifies documents without selectable page text', () => {
    expect(hasExtractableText([{ page_number: 1, text: ' ' }, { page_number: 2, text: '' }])).toBe(false)
  })

  it('keeps the explicit 92% on-time delivery statement on page 4', async () => {
    const sourceText = 'Delivery performance: 92% on-time.'
    const pages = await extractPagesFromDocument({
      numPages: 4,
      getPage: async (pageNumber) => ({
        getTextContent: async () => ({
          items: pageNumber === 4 ? [{ str: sourceText }] : [],
        }),
      }),
    })

    expect(pages[3]).toEqual({ page_number: 4, text: sourceText })
  })
})
