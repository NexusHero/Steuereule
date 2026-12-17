import { asCents, CHURCH_CODES, WHOLE_EURO, euroFromCents, exactCentsFromText, type Cents, type PayrollAmounts } from '@steuereule/core'
import { z } from 'zod'

const PREFIX = 'pay1:'

// The names belong to the installed contract. The prefix inside the ciphertext determines the unit.
function schema(read: (amount: number) => Cents) {
  const amount = z.number().nonnegative().transform(read)
  return z.object({
    kind: z.enum(['regulaer', 'minijob']),
    church: z.enum(CHURCH_CODES).nullable(),
    grossEur: amount, wageTaxEur: amount, soliEur: amount, churchTaxEur: amount,
    employeeSocialEur: amount, employerSocialEur: amount, netEur: amount,
    employerFlatTaxEur: amount.optional(), flatWageTaxEur: amount.optional(),
    flat37bTaxEur: amount.optional(), flatChurchTaxEur: amount.optional(), bavSupportEur: amount.optional(),
  }).strict()
}

const canonical = schema(asCents)
// Pre-pay1 clients could persist extra decimal places. Reproduce the historical
// journal's rounding, even for binary ties such as 1.005. Never use it on new input.
const legacy = schema(value => asCents(Math.round(value * WHOLE_EURO)))

export function readPayroll(raw: string): PayrollAmounts {
  const minor = raw.startsWith(PREFIX)
  return (minor ? canonical : legacy).parse(JSON.parse(minor ? raw.slice(PREFIX.length) : raw))
}

export function storePayroll(amounts: PayrollAmounts, minor: boolean): string {
  const validated = canonical.parse(amounts)
  if (minor) return PREFIX + JSON.stringify(validated)
  return JSON.stringify(validated, (_key, value: unknown) => {
    if (typeof value !== 'number') return value
    const eur = euroFromCents(asCents(value))
    if (exactCentsFromText(String(eur)) !== value) throw new RangeError('Payroll exceeds legacy precision')
    return eur
  })
}
