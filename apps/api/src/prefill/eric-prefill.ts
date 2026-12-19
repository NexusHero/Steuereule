import { runEric } from '../common/eric-sidecar.js'
import { accessSync, constants } from 'node:fs'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { asCents, isIsoDate, isPensionType, LSTB_REPORT_LINES, type TaxOfficeReport } from '@steuereule/core'
import { UnavailableError } from '../common/domain-error.js'
import { prefillFakeEnabled } from '../config/prefill.js'
import { FakePrefillSource } from './fake-prefill-source.js'
import { UnavailablePrefillSource } from './unavailable-prefill-source.js'
import type { PrefillSource, RevocationResult } from './prefill-source.js'

const cent = z.int().nonnegative().transform(asCents)
const base = {
  id: z.string().trim().min(1).max(128), sender: z.string().trim().min(1).max(256),
  taxYear: z.int(), reportedOn: z.string().refine(isIsoDate), version: z.int().positive(),
}
const report = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('lohnsteuerbescheinigung'), amounts: z.partialRecord(z.enum(LSTB_REPORT_LINES), cent) }),
  z.strictObject({ ...base, kind: z.literal('rentenbezugsmitteilung'), annualAmount: cent, startYear: z.int().positive(),
    pensionKind: z.string().refine(isPensionType).transform(value => {
      if (!isPensionType(value)) throw failure()
      return value
    }) }),
  z.strictObject({ ...base, kind: z.literal('kranken-pflegeversicherung'), basicHealth: cent, care: cent }),
  z.strictObject({ ...base, kind: z.literal('altersvorsorgevertrag'), contribution: cent }),
  z.strictObject({ ...base, kind: z.literal('basisrente'), contribution: cent }),
])
const protocol = 'belegabruf-test-v1'
const envelope = z.strictObject({ protocol: z.literal(protocol), unit: z.literal('cent'), reports: z.array(report).max(500) })
type Input = { action: 'request' | 'activate' | 'retrieve' | 'revoke'; taxId: string; code?: string; taxYears?: readonly number[] }
const failure = () => new UnavailableError('PREFILL_UNAVAILABLE', 'Der Testabruf ist nicht verfügbar.')

/** Internal test contract only. The licensed ERiC procedure and its approval are still outstanding. */
export class EricPrefillSource implements PrefillSource {
  readonly available = true
  constructor(private readonly invoke: (input: Input) => Promise<unknown>) {}

  private async checked<T>(input: Input, schema: z.ZodType<T>): Promise<T> {
    try {
      return schema.parse(await this.invoke(input))
    } catch {
      // Neither validation messages nor subprocess diagnostics may expose the code or tax id.
      throw failure()
    }
  }

  async request(taxId: string) {
    await this.checked({ action: 'request', taxId }, z.strictObject({ requested: z.literal(true) }))
  }

  async activate(taxId: string, code: string) {
    return (await this.checked({ action: 'activate', taxId, code }, z.strictObject({ activated: z.boolean() }))).activated
  }

  async retrieve(taxId: string, code: string, taxYears: readonly number[]): Promise<TaxOfficeReport[]> {
    const { reports } = await this.checked({ action: 'retrieve', taxId, code, taxYears }, envelope)
    const ids = new Set<string>()
    for (const row of reports) {
      if (!taxYears.includes(row.taxYear) || ids.has(row.id)) throw failure()
      if (row.kind === 'rentenbezugsmitteilung' && row.startYear > row.taxYear) throw failure()
      ids.add(row.id)
    }
    return reports
  }

  async revoke(taxId: string, code: string): Promise<RevocationResult> {
    const result = await this.checked({ action: 'revoke', taxId, code }, z.strictObject({ revoked: z.boolean() }))
    return result.revoked ? 'widerrufen' : 'nicht-unterstuetzt'
  }
}

async function call(cli: string, input: Input): Promise<unknown> {
  const json = await runEric(cli, [], JSON.stringify({ protocol, ...input }), { timeout: 30_000, maxBuffer: 1024 * 1024 })
  return JSON.parse(json)
}

export function configuredPrefill(env: NodeJS.ProcessEnv = process.env): PrefillSource {
  if (prefillFakeEnabled(env)) return new FakePrefillSource()
  const cli = env.ERIC_TEST_SIDECAR?.trim()
  if ((env.NODE_ENV === 'test' || env.NODE_ENV === 'development') && cli && isAbsolute(cli)) {
    try {
      accessSync(cli, constants.X_OK)
      return new EricPrefillSource(input => call(cli, input))
    } catch { return new UnavailablePrefillSource() }
  }
  return new UnavailablePrefillSource()
}
