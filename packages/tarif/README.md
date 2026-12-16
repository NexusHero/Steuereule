# @steuereule/tarif

German income tax tariff (§ 32a EStG) with solidarity surcharge and church tax, for the tax years 2022 to 2026, and the wage tax an employer withholds (Lohnsteuer, Programmablaufplan of the BMF) for 2025 and 2026. No dependencies, plain ESM, TypeScript types included.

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

## Wage tax (Lohnsteuer)

```ts
import { calculateFactor, calculateWageTax } from '@steuereule/tarif'

calculateWageTax({
  year: 2026,
  taxClass: 4, // Steuerklasse I to VI (§ 38b EStG)
  factor: 0.936, // optional, class IV only: Faktorverfahren (§ 39f EStG)
  gross: 5000, // gross wage of the pay period, in euros
  period: 'month', // or 'year'
  healthAdditionalRate: 2.9, // Zusatzbeitragssatz of the statutory health insurance, in percent
  churchTaxRate: 0.09, // optional
  childAllowances: 1, // optional, Zahl der Kinderfreibeträge
  care: { childlessSurcharge: false, saxony: false, childDiscounts: 0 }, // optional
})
// { wageTax, solidaritySurcharge, churchTaxBase, churchTax }  euros with cents

calculateFactor({ year: 2026, partnerA: { annualGross: 60000, healthAdditionalRate: 2.9 }, partnerB: { annualGross: 25000, healthAdditionalRate: 2.9 } })
// { expectedIncomeTax: 10112, wageTaxClassIV: 10798, factor: 0.936 }  (Y, X and Y : X, § 39f Abs. 1 EStG)
```

For integer payroll inputs, `calculateWageTaxInCents` takes `grossCent` and returns `wageTaxCent`, `solidaritySurchargeCent`, `churchTaxBaseCent` and `churchTaxCent`. For example, €5,000.01 is `grossCent: 500001`. The payroll program receives that integer directly. `calculateFactorFromCents` accepts `annualGrossCent` for each partner. Its statutory X and Y results are still in whole euros. Both entry points reject fractional cents.

The wage tax is the BMF's Programmablaufplan (PAP) itself, not a transcription: the BMF publishes the PAP as XML pseudocode written for `java.math.BigDecimal`, and `src/wage-tax/pap-compiler.ts` translates it statement for statement into `src/wage-tax/generated/`, running on an exact decimal type with Java's semantics (`src/wage-tax/big-decimal.ts`). The results are checked against the BMF Lohnsteuerrechner and the BMF Faktorverfahren calculator to the cent, per class, with and without factor (`wage-tax-reference.test.ts`, values in `src/__fixtures__/bmf-lohnsteuer.<year>.json`).

Years: 2025 and 2026, the years the BMF publishes the pseudocode for. For 2022 to 2024 it publishes only the PDF of the PAP (and two PAPs within 2023 and within 2024), so those years are not offered rather than transcribed by hand.

Scope: an employee with a regular wage and statutory pension, unemployment, health and care insurance. Versorgungsbezüge, the Altersentlastungsbetrag, sonstige Bezüge, private health insurance and a Freibetrag on the Lohnsteuerabzugsmerkmale are in the PAP but not passed by this API yet. The factor is computed without Freibeträge (§ 39f Abs. 1 Satz 6 EStG).

## What it does not do

It taxes the taxable income you pass in. It does not derive that income from receipts, and it does not apply child allowances, the Günstigerprüfung or the progression clause. It is not tax advice.

## License

MIT. The application around it is under a different license; this package is the tariff only.

## For maintainers

The package lives in the Steuereule monorepo and is built so it can be cut out of it: it imports nothing from the rest of the repository, and the repository imports it like any other dependency (`packages/core/src/math/tarif.ts` is the one seam, with the German names the core still uses).

- `src/tax-years.ts` holds the legal parameters per year, `src/tarif.ts` the formulas, `src/index.ts` the public API. Everything exported from `index.ts` is the public contract; the rest is internal.
- `src/wage-tax/` holds the wage tax: the public API (`wage-tax.ts`), the decimal type, the PAP compiler and its output (`generated/`, do not edit).
- Tests next to the code: examples with their § in `tarif.test.ts`, input guards, property tests (`fast-check`), and checks against the BMF calculator (`reference.test.ts`, values in `src/__fixtures__/`) and against the BMF pseudocode (`pap-xml.test.ts`, `pap-reference.test.ts`). Coverage gate 90 %, mutation gate 94 % (`stryker.config.json`).
- A new tax year: add its coefficients to `TAX_YEARS` and `SOLI_EXEMPTION_LIMITS` in `tax-years.ts`, fetch the BMF reference values (`scripts/tax-reference/fetch-bmf-ekst.mjs`) and add the PAP copy; the weekly BMF watch workflow reports when a year is due.
- A new or changed PAP pseudocode for the wage tax: put the XML and its manifest entry in `src/__fixtures__/bmf-pap-xml/`, run `node packages/tarif/scripts/generate-wage-tax.mjs`, add the year to `WAGE_TAX_YEARS` and `PAPS` in `src/wage-tax/wage-tax.ts`, and fetch its BMF values with `node scripts/tax-reference/fetch-bmf-lst.mjs <year>`. A construct the compiler does not know makes the generation fail rather than translate it by a guess.
- `pnpm --filter @steuereule/tarif test` runs the unit tests and then builds the package and runs a smoke test on the built output in plain Node.
- Release: `pnpm publish` (not `npm publish`) so the `publishConfig` of `package.json` switches `exports` from `src` to `dist`. Not published yet.
