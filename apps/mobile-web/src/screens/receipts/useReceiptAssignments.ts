import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getReceiptControllerListQueryKey, useReceiptControllerSetAssignment } from '@steuereule/api-client'
import { triggerSaveErrorHaptic } from '../shared/saveFeedback'

interface Assignment {
  readonly id: string
  readonly taxYear: number
  readonly proposalDismissed?: boolean
}

const concurrency = 3

export function useReceiptAssignments() {
  const client = useQueryClient()
  const { mutateAsync } = useReceiptControllerSetAssignment()
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ error: unknown; failed: Assignment[]; total: number } | null>(null)

  // Do not start further writes after leaving the inbox.
  useEffect(() => () => { running.current = false }, [])

  async function assign(items: readonly Assignment[]) {
    if (running.current || !items.length) return
    running.current = true
    setBusy(true)
    setFailure(null)
    const failed: Assignment[] = []
    let firstError: unknown
    const queue = items.values()
    async function worker() {
      for (const item of queue) {
        if (!running.current) return
        const { id, taxYear, proposalDismissed = false } = item
        try {
          await mutateAsync({ id, data: { taxYear, proposalDismissed } })
        } catch (error) {
          firstError ??= error
          failed.push(item)
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
      if (failed.length && running.current) {
        triggerSaveErrorHaptic()
        setFailure({ error: firstError, failed, total: items.length })
      }
      await client.invalidateQueries({ queryKey: getReceiptControllerListQueryKey() })
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return { assign, busy, failure }
}
