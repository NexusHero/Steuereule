# @steuereule/tarif

German income tax tariff (§ 32a EStG) with solidarity surcharge and church tax, for the tax years 2022 to 2026. No dependencies, plain ESM, TypeScript types included.

The tariff values are checked in the Steuereule repository against the BMF calculator (`bmf-steuerrechner.de`) to the euro, for every supported year, single and joint assessment.

```ts
import { calculateIncomeTax } from '@steuereule/tarif'

const result = calculateIncomeTax({
  taxableIncome: 60_000, // zu versteuerndes Einkommen, in euros
  year: 2025,
  filing: 'single', // or 'joint' (Splittingtarif; pass the combined income)
  churchTaxRate: 0.09, // 0, 0.08 or 0.09
})
// { incomeTax, solidaritySurcharge, churchTax, total }  all in euros
```

| Field | Rounding |
|---|---|
| `incomeTax` | whole euros, rounded down (§ 32a EStG) |
| `solidaritySurcharge` | euros with cents, 0 below the exemption limit (§ 4 SolZG) |
| `churchTax` | whole euros, rounded down |

`year` is typed as `IncomeTaxYear`; `SUPPORTED_TAX_YEARS` lists the years. A negative or non-finite income, an unsupported year or another church tax rate throws a `RangeError`.

## What it does not do

It taxes the taxable income you pass in. It does not derive that income from receipts, and it does not apply child allowances, the Günstigerprüfung or the progression clause. It is not tax advice.

## License

MIT. The application around it is under a different license; this package is the tariff only.
