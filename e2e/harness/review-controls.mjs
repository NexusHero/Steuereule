// Cross-check the names, links and review states seen by keyboard users on the live page.
// Some journeys deliberately have no partner, receipts, pending drafts or open issues.
export async function assertReviewControls(page) {
  const problems = await page.evaluate(() => {
    const issues = []
    const byId = id => document.querySelectorAll('[data-testid="' + CSS.escape(id) + '"]')
    const visible = el => el.getClientRects().length && !el.closest('[aria-hidden="true"], [inert]')
    const named = el => Boolean(el.getAttribute('aria-label')?.trim() || el.textContent?.trim() || el.querySelector('input[aria-label]'))
    function check(id, interactive = false) {
      const shown = [...byId(id)].filter(visible)
      for (const item of shown) {
        if (!named(item)) issues.push(id + ' has no label')
        if (interactive && !item.matches('button, input, [role=button], [role=radio], [role=checkbox]') && !item.querySelector('input, button, [role=button]')) {
          issues.push(id + ' has no interactive role')
        }
      }
      return shown
    }
    for (const id of [
      'verlauf-ohne-werte', 'verlauf-aktualisierung', 'strom-druck-fehler', 'strom-druck-offen',
      'cockpit-eingereicht-stand', 'haushalt-bereits-erfasst', 'saldo-vorauszahlungen', 'chat-question-pending',
    ]) check(id)
    for (const id of [
      'einstieg-kapital', 'einstieg-vermietung', 'cockpit-veranlagungsart', 'chat-year-status', 'chat-haushalt-oeffnen', 'chat-haushalt-spaeter',
      'chat-haushalt-zurueck', 'chat-open-business', 'review-edit', 'review-book',
    ]) check(id, true)
    const both = (a, b) => {
      if (check(a).length && check(b).length) issues.push(a + ' contradicts ' + b)
    }
    both('strom-druck-fehler', 'strom-druck-offen')
    both('chat-haushalt-oeffnen', 'chat-haushalt-zurueck')
    const review = check('chat-review-count', true)
    const panel = check('eule-review-count')
    if (review.length && panel.length && review[0].textContent !== panel[0].textContent) issues.push('different open draft counts')
    if (check('ust-prognose', true).length && !check('ust-vergleich').length) issues.push('missing forecast result')
    if (check('review-preview', true).length) {
      for (const id of ['review-document', 'review-date', 'review-account-0', 'review-amount-0']) {
        if (!check(id, true).length) issues.push('missing booking field ' + id)
      }
    }
    for (const el of document.querySelectorAll('[data-testid^="review-account-"]')) {
      const index = el.dataset.testid.slice('review-account-'.length)
      if (visible(el) && !check(`review-amount-${index}`, true).length) issues.push('missing amount for booking line ' + index)
    }
    for (const el of document.querySelectorAll('[data-testid^="review-key-"], [data-testid^="ausdruck-korrektur-"], [data-testid*="-quelle-"]')) {
      check(el.dataset.testid, true)
    }
    for (const el of document.querySelectorAll('[data-testid^="review-file-"]')) {
      if (visible(el) && !el.closest('[data-testid="chat-document-report"]')) issues.push('receipt outside the report')
      check(el.dataset.testid)
    }
    return issues
  })
  if (problems.length) throw new Error('Review control checks: ' + problems.join(', '))
}
