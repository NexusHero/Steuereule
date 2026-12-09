/**
 * The server switch of the electronic filing of the income tax return (ADR-0127 §3):
 * `ELSTER_EST_TRANSMISSION_ENABLED`. Off by default; only an explicit on turns it on, and on alone sends
 * nothing: the transmitter and the record store must be there as well. Read on every call, like the other
 * switches.
 */
export function returnTransmissionEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.ELSTER_EST_TRANSMISSION_ENABLED?.trim().toLowerCase()
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on'
}
