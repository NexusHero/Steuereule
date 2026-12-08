/**
 * The server switch of the electronic retrieval of the Steuerbescheid (ADR-0128 §3):
 * `ELSTER_NOTICE_RETRIEVAL_ENABLED`. Off by default; only an explicit on turns it on, and on alone retrieves
 * nothing: the notice source must be there as well. Read on every call, like the other switches.
 */
export function noticeRetrievalEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.ELSTER_NOTICE_RETRIEVAL_ENABLED?.trim().toLowerCase()
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on'
}
