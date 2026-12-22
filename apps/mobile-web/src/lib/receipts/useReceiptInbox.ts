import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { getReceiptControllerListQueryKey, receiptControllerList, type ReceiptControllerListOrdner, type ReceiptPageResponseDto } from '@steuereule/api-client'

export const RECEIPT_PAGE_SIZE = 30

export interface ReceiptInboxOptions {
  /** Only the Belege of this folder; the counts of the page still cover all of them. */
  readonly folder?: ReceiptControllerListOrdner | undefined
  readonly limit?: number
  readonly enabled?: boolean
}

/**
 * The Belege inbox in pages, newest first. The key starts with the list's own key, so every
 * `invalidateQueries({ queryKey: getReceiptControllerListQueryKey() })` of an upload, a reassignment or
 * a delete refreshes the pages loaded so far.
 */
export function useReceiptInbox({ folder, limit = RECEIPT_PAGE_SIZE, enabled = true }: ReceiptInboxOptions = {}) {
  return useInfiniteQuery({
    queryKey: [...getReceiptControllerListQueryKey(), 'pages', folder ?? 'alle', limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<ReceiptPageResponseDto> => {
      // A failure rejects with an ApiError (WEB-28); the screen reads it through net/apiFailure.
      const response = await receiptControllerList({ limit, ...(pageParam !== undefined ? { cursor: pageParam } : {}), ...(folder !== undefined ? { ordner: folder } : {}) })
      return response.data
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled,
  })
}

/** Verify every page before relying on any saved source reference or resume marker. */
export async function readReceiptInbox() {
  const docs: ReceiptPageResponseDto['items'][number][] = []
  const seen = new Set<string>()
  let cursor: string | undefined
  do {
    const { data } = await receiptControllerList({ limit: RECEIPT_PAGE_SIZE, ...(cursor ? { cursor } : {}) })
    docs.push(...data.items)
    cursor = data.nextCursor ?? undefined
    if (cursor && seen.has(cursor)) throw new Error('Invalid receipt page')
    if (cursor) seen.add(cursor)
  } while (cursor)
  return docs
}
