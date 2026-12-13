import { expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithQuery } from '../../../test/test-render'
import { SecurityNotices } from './SecurityNotices'

it.each(['de', 'en'] as const)('shows approved release text in %s', language => {
  const notice = { id: 'TEST', de: 'Bitte aktualisieren', en: 'Please update' }
  renderWithQuery(<SecurityNotices notices={[notice]} />, { language })
  expect(screen.getByRole('alert').textContent).toBe(notice[language])
})

it('requires distinct identifiers and both translations for each published notice', async () => {
  const { default: notices }: { default: { id: string; de: string; en: string }[] } = await import('./security-notices.json')
  expect(new Set(notices.map(item => item.id)).size).toBe(notices.length)
  for (const notice of notices) {
    for (const text of [notice.id, notice.de, notice.en]) expect(text.trim()).not.toBe('')
  }
})
