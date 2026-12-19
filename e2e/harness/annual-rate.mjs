// Choosing the official annual rate commits it immediately. Clicking Save again
// with an unchanged value does not create another request.
export async function selectAnnualRate(page, year, person, expected) {
  function isRateWrite(response) {
    const url = new URL(response.url())
    return response.request().method() === 'PUT' &&
      url.pathname.endsWith('/v1/steuerjahre/' + year + '/ch-lohnausweis/wechselkurs') &&
      (url.searchParams.get('person') ?? 'A') === person
  }
  const [response] = await Promise.all([
    page.waitForResponse(isRateWrite, { timeout: 15_000 }),
    page.getByTestId('ch-wechselkurs-jahresdurchschnitt').click(),
  ])
  if (!response.ok()) throw new Error(`Saving the annual rate for ${person} in ${year} returned HTTP ${response.status()}`)
  const { exchangeRate } = await response.json()
  if (exchangeRate?.mode !== 'jahresdurchschnitt' || exchangeRate.month !== String(year) || exchangeRate.rate !== expected) {
    throw new Error(`Unexpected annual rate for ${person} in ${year}`)
  }
}
