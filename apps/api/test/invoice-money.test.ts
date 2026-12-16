import { describe, expect, it } from 'vitest'
import { invoiceMoney } from '@steuereule/core/invoices'

describe('explicit receipt units', () => {
  it.each([
    ['Versand 4,90 EUR\nGesamtbetrag 1.234,56 EUR', { cent: 123456 }],
    ['Rechnungsbetrag 1.234,56 €', { cent: 123456 }],
    ['Total CHF 1’234.56', { rappen: 123456 }],
    ["CHF 1'234.56", { rappen: 123456 }],
    ['1234.56 CHF', { rappen: 123456 }],
    ['Total Fr. 1’234.56', { rappen: 123456 }],
    ['Total CHF 0.01', { rappen: 1 }],
    ['Rechnung EUR 0,01', { cent: 1 }],
    ['Monitor 480 EUR am 10.05.2025', { cent: 48000 }],
    ['Brot Milch 7,40 EUR 12.06.2025', { cent: 740 }],
    ['Total 0 CHF', { rappen: 0 }],
    ['Total 0,10 €', { cent: 10 }],
    ['Total EUR 1.00', { cent: 100 }],
    ['Total 1\u202f234,56 EUR', { cent: 123456 }],
    ['Summe 12,99 EUR\nZu zahlen 12,99 EUR', { cent: 1299 }],
    ['Gesamt 25,98EUR', { cent: 2598 }],
    ['Total 25.98CHF\nGesamt CHF25.98', { rappen: 2598 }],
    ['Total CHF 146.–', { rappen: 14600 }],
  ] as const)('reads %s exactly without FX', (text, amount) => {
    expect(invoiceMoney(text)).toEqual({ kind: 'exact', amount })
  })

  it.each(['Rechnung CHF 1.234', 'Rechnung 1,234 EUR', 'Rechnung 100.9999 EUR', 'Total 1.234,56', 'Versand 20 EUR\nGesamt 100 CHF',
    'Rechnung 12 EUR\n12 EUR', 'Total 12CHF\nSumme 12EUR', 'Porto 12USD\nGesamt 20EUR', 'Total 12EURopäisch',
    'Rechnung 50 USD', 'Rechnung 100 EUR 200 EUR', 'Rechnung -130,20 EUR', 'Rechnung - 130,20 EUR', 'Rechnung CHF 1 234.56', 'Rechnung 1..000,00 EUR', 'CHF 100 EUR',
    'Summe EUR 100\nGesamt EUR 200', 'Versand 2 EUR\nGesamt 5,60', 'Rechnungsbetrag EUR 100.000.000.000.000,00',
  ])('does not silently take a partial amount from %s', text => {
    expect(invoiceMoney(text)).toEqual({ kind: 'review' })
  })

  it('leaves text without a monetary signal alone', () => {
    expect(invoiceMoney('Kurs am 01.05.2025')).toEqual({ kind: 'none' })
  })
})
