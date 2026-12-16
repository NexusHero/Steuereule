# Tax money rollout

[ADR-0132](../../docs/adr/0132-tax-money-units.html) covers the decision and the proposed retirement of the legacy API representation.

## Input and display

| Original | Tagged value | Plaintext inside encrypted storage in release two |
| --- | --- | --- |
| 1.234,56 EUR | `{"cent":123456}` | `ct1:123456` |
| 1’234.56 CHF | `{"rappen":123456}` | `rp1:123456` |
| 0,01 EUR | `{"cent":1}` | `ct1:1` |

Read the currency adjacent to the number. Equal, explicitly labelled totals on an invoice can agree. Conflicting totals, mixed currencies, incomplete precision and an ambiguous separator require review. Keep the original amount. Never infer a quote from the address, the account, or the size of the number. Never apply a CHF amount to a EUR field without a separate conversion.

## Interfaces

- The browser negotiates `x-tax-money: minor-v1` on the routes registered by `taxWire.applies`. For example, PUT a wage-tax field with `{"kind":"erfasst","value":{"cent":123456}}`. Additional keys, wrong units and unsafe or fractional integers fail validation.
- Employee payroll, VAT, business results, late fees and reassigned receipt parses participate in the same negotiation. Amounts already defined as integer minor units (including journal lines) keep that representation. For payroll returns, keys 86 and 90 count employees. The same key 86 in a VAT return is an amount. Free text on an ELSTER line remains text.
- The generator rejects a monetary schema on an unmapped path. Contract tests traverse every JSON operation, including routes with no monetary metadata. Review new numbers, free text and maps before classifying them.
- Use `bruttoACent` and `bruttoBCent` for the two annual wages in the tax-class comparison. Use `zveBCent` for the partner's taxable income in the filing comparison. That value must be divisible by 100. Rates stay rates. Queries without the header retain the legacy names.
- MCP v2 declares `einheit` and `schrittweite` for editable monetary fields. Step 1 permits individual cents or rappen. Step 100 requires whole euros or francs. Reports use integer keys ending in `Cent` or `Rappen`.
- After changing the DTO metadata run `pnpm --filter @steuereule/api openapi:spec`. Review the generated contract and run `pnpm --filter @steuereule/api test tax-wire-openapi`. Run `pnpm --filter @steuereule/api prisma:generate` after changing a Prisma field annotation.
- Wage certificates, Swiss salary statements, commuting and work expenses, prepayments, children, pensions, capital, rental properties and assessments use branded cents and rappen from validation through persistence. The canonical schema for those routes must be integer. The generator then publishes the installed clients' numeric or text schema. Legacy conversion errors retain `VALIDATION_FAILED`, tagged errors use `MONEY_UNIT_INVALID` and both identify the failing field.
- Swiss statement and cockpit summaries add the converted items in cents. The assessment uses the CHF totals for the wage and credit, with the same directions in both filing modes and history (ADR-0094). Preserve the additive columns of the paper form separately. Kz 135 (2024 line 24, 2025 line 25) limits the disclosed withholding to 4.5% of gross, without first rounding to francs. The original amount from the certificate remains unchanged. This ceiling alone does not allocate withholding across tax-exempt income. The remaining allocation difference is tracked separately in the reference cases.
- Self-paid health contributions are summed in cents per person and box. Round the completed whole-euro expense box up only once. A joint return still has two boxes.
- Anlage N-Gre keeps each currency in its own minor unit. The exchange rate is applied explicitly. Field 135 prints both fractional digits in each currency. Account JSON and PDF exports decode tagged storage at the output boundary.
- The repositories for the 95 encrypted fields marked `@money` now own their readers and writers. The former blanket Prisma money interceptor is gone. Interview answers, confirmation proposals and structured chat values derive the unit from the question or target field, including companion values and undo snapshots. The effect of accepting a draft is a signed interval in cents. Display labels and free text remain text.
- The pension, capital and prepayment readers preserve the printed EUR amount in cents. Only their suggestions use the destination field's step. For example, 18.234,56 EUR gives 1823456 cents in the pension reader and 1823400 cents for a whole-euro annual pension field. Interest income and a previously used savings allowance also round down when the line requires whole euros. A pension exemption rounds up. A withheld capital tax of 308,64 EUR gives 30864 cents at both steps.
- Filing versions freeze wages, withheld tax, work expenses and the estimate range in cents. Only the single comparison point of a range is rounded to a whole euro. Both storage formats decode to the same snapshot. The account export projects both forms to the same euro amounts.
- A complete prepayment notice writes the summed cents to the interview. A manually entered total is preserved when it differs from the prior notice.
- The tax class comparison reads `bruttoACent` and `bruttoBCent` directly for tagged requests. The monthly gross, payroll tax, contributions, withholding and settlement use integer cents. The statutory annual X and Y figures for the factor use whole euros. Church tax rates and the factor are dimensionless.
- Cockpit wages, income splits, the settled value and the uncertainty range stay in cents. The household MCP tool reports valueCent, fromCent, toCent, unconfirmedSumCent or sumCent. Open items and conflicts stay counts.
- The public estimate declares the full solidarity surcharge, business income, loss deductions, and trade tax credit and basis in the same integer schema as wages. The household breakdown never leaves this HTTP route. The internal estimate used for projections still has a major-unit contract.
- Deadline minimums, suggestion cards and both recommendation paths now carry cents internally. The names ending in Eur in the v1 response are retained for existing clients. The donation hint reads integer interview answers and rounds its illustrative saving to whole euros. Home-office dismissal keys still use the original display amount.
- Wage-tax allowance inputs, proposed amounts and ranges use cents. Individual work expenses stay with their owner. A split of an odd shared amount allocates the extra cent once to A and the remainder to B. The allowance and the filing comparison share the same integer tariff calculation. The prior-year estimate and advisor digest are still adapted on read.
- The filing comparison reads tagged partner income and payroll directly in cents. The separate tariff floors each base. The splitting tariff first combines both bases and floors half to a whole euro. The solidarity surcharge stays in cents. The MCP comparison uses a proportional split of the estimate and returns integer fields ending in Cent.
- In whole-euro fields round completed expense lines upwards and gross wages downwards, following the [2024 instructions](https://www.finanzamt-rente-im-ausland.de/export/sites/fmria/de/.galleries/formulare/Formulare-2024-Einkommensteuer/ESt-1_A_2024-RiA-komplett.pdf#page=7) and [2025 instructions](https://www.finanzamt-rente-im-ausland.de/export/sites/fmria/de/.galleries/formulare/Formulare-2025-Einkommensteuer/ESt_1_A_2025_Anleitung.pdf#page=5). For Kz 380, sum the two separately printed expense lines. Keep each receipt in cents until its line is complete. These instructions apply to the filing. Do not silently round an unexpected fractional basis in an assessment notice. Return the original in the review note or the MCP review list.
- The assessment comparison uses the precision of the printed line. Gross wages and taxable income are compared in whole euros. Wage tax credits, solidarity surcharge, church tax and signed balances keep every cent. Comparing does not edit the filing.
- Remaining major-unit projections include the text field access interface, public chat messages, some estimate inputs and shared reports. The storage switch does not remove these compatibility adapters.

## Existing encrypted data

1. Verify a restorable backup. Leave `TAX_MONEY_STORAGE` unset for the first release. All readers accept both formats and writers remain compatible with the previous release, including frozen filings. The write migration refuses to run.
2. Confirm that all running processes, workers and rollback versions support both formats. Enable `TAX_MONEY_STORAGE=minor-v1` in the second release. Wait for all writers to roll forward. Use the same setting, field keys and keystore configuration for the migration job.
3. Run `pnpm --filter @steuereule/api backfill:tax-money` without write access first. Check the aggregate counts and investigate missing keys or unreadable records before applying. The job reports no field values.
4. Run `pnpm --filter @steuereule/api backfill:tax-money --apply` only for an authorized migration. The old ciphertext is part of the update condition so concurrent edits win. The domain modification time is preserved.
5. Repeat the inventory. Require zero pending, conflicting and unreadable records. Never roll back past the dual-reader release after enabling tagged writes.

Untagged values remain in major units even when they are integers. Structured chat metadata uses `ad1:`, rental repairs use `betragCent`, and new filing snapshots declare their unit. Repeating the migration leaves tagged amounts unchanged. Archived filings, uploaded documents and conversation prose remain untouched.
