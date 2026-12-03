/**
 * The Belegabruf's source (ADR-0121 rule 16). Until the ERiC adapter exists the only source is the fake with
 * synthetic reports, and only off a deployment: `BELEGABRUF_FAKE` on and `NODE_ENV` not production. Read on every
 * call, like the other switches.
 */
export function prefillFakeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.BELEGABRUF_FAKE?.trim().toLowerCase()
  return env.NODE_ENV !== 'production' && (raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on')
}
