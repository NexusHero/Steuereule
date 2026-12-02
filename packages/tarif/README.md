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

## For maintainers

The package lives in the Steuereule monorepo and is built so it can be cut out of it: it imports nothing from the rest of the repository, and the repository imports it like any other dependency (`packages/core/src/math/tarif.ts` is the one seam, with the German names the core still uses).

- `src/tax-years.ts` holds the legal parameters per year, `src/tarif.ts` the formulas, `src/index.ts` the public API. Everything exported from `index.ts` is the public contract; the rest is internal.
- Tests next to the code: examples with their § in `tarif.test.ts`, input guards, property tests (`fast-check`), and checks against the BMF calculator (`reference.test.ts`, values in `src/__fixtures__/`) and against the BMF pseudocode (`pap-xml.test.ts`, `pap-reference.test.ts`). Coverage gate 90 %, mutation gate 94 % (`stryker.config.json`).
- A new tax year: add its coefficients to `TAX_YEARS` and `SOLI_EXEMPTION_LIMITS` in `tax-years.ts`, fetch the BMF reference values (`scripts/tax-reference/fetch-bmf-ekst.mjs`) and add the PAP copy; the weekly BMF watch workflow reports when a year is due.
- `pnpm --filter @steuereule/tarif test` runs the unit tests and then builds the package and runs a smoke test on the built output in plain Node.
- Release: `pnpm publish` (not `npm publish`) so the `publishConfig` of `package.json` switches `exports` from `src` to `dist`. Not published yet.
