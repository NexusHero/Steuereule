// The local inbox of the compose stack (Mailpit's HTTP API). Only the production compose stack has one: the API of
// the other gate stacks logs its mails and keeps no body. The API reaches Mailpit over SMTP with TLS; this reads it.
import { fail } from './rate-limit.mjs'

export const MAILPIT_ORIGIN = process.env.MAILPIT_ORIGIN ?? 'http://localhost:8025'

/** The messages addressed to `address`, newest first, each with its text body (`Subject`, `Text`, `HTML`, ...). */
export async function inboxMessagesFor(address, origin = MAILPIT_ORIGIN) {
  const search = await fetch(`${origin}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`)
  if (!search.ok) fail(`Mailpit search answered ${search.status}: is the local inbox at ${origin} up (MAILPIT_ORIGIN)?`)
  const { messages } = await search.json()
  return Promise.all(
    messages.map(async (message) => {
      const full = await fetch(`${origin}/api/v1/message/${message.ID}`)
      if (!full.ok) fail(`Mailpit message ${message.ID} answered ${full.status}`)
      return full.json()
    }),
  )
}

/** Every http(s) URL in a text body, in order. */
export function linksIn(text) {
  return [...(text ?? '').matchAll(/https?:\/\/[^\s<>"')]+/g)].map((match) => match[0])
}
