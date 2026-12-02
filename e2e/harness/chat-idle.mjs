// Whether the owl's chat on a page is free to take a message. Shared by every gate and scenario that types into it.
//
// The owl opens an empty conversation herself when the case changed since her last opening (ADR-0067 §11): the app
// reads the session, then `/advisor/opening`, and, when that says `shouldOpen`, starts a turn nobody typed
// (apps/mobile-web/src/screens/advisor/OwlModeScreen.connected.tsx). That happens some time after the chat panel is
// on screen, depending on how fast the API answers. A message typed meanwhile meets a composer that is busy: the
// send button is disabled (or is the stop button), and the click either waits for 30 s or sends nothing. Waiting for
// the panel to be visible does not tell whether the opening has run; the requests do.
import { fail } from './rate-limit.mjs'

const isOpeningRead = (request) => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/advisor/opening')
export const isTurn = (request) => request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/advisor/stream')

/**
 * What the chat of a page is doing, read off its own requests. While any turn streams the send button is the stop button, so a
 * message sent then is not sent. The reads, an announced opening and the running turns tell when the chat is free.
 */
const chats = new WeakMap()

/** `onTurn` is called for every turn that leaves the page (the owl's own openings included); the first watch of a page registers its listeners once. */
export function watchChat(page, { onTurn } = {}) {
  let chat = chats.get(page)
  if (chat) {
    if (onTurn) chat.onTurn.add(onTurn)
    return chat
  }
  chat = { readingOpening: 0, openingAnnouncedAt: null, turnsRunning: 0, onTurn: new Set(onTurn ? [onTurn] : []) }
  page.on('request', (request) => {
    if (isOpeningRead(request)) chat.readingOpening += 1
    if (isTurn(request)) {
      for (const listener of chat.onTurn) listener()
      chat.turnsRunning += 1
      // Any turn settles the announcement: the opening itself, or a message that got in first (the conversation
      // is then no longer empty and the owl does not open it).
      chat.openingAnnouncedAt = null
    }
  })
  page.on('response', async (response) => {
    if (!isOpeningRead(response.request())) return
    const answer = await response.json().catch(() => null)
    if (answer?.shouldOpen === true && chat.turnsRunning === 0) chat.openingAnnouncedAt = Date.now()
    chat.readingOpening -= 1
  })
  const ended = (request) => {
    if (isTurn(request)) chat.turnsRunning -= 1
    // A read that failed gets no response event; one that got its response was counted down there.
    if (isOpeningRead(request) && request.failure() !== null) chat.readingOpening -= 1
  }
  page.on('requestfinished', ended)
  page.on('requestfailed', ended)
  chats.set(page, chat)
  return chat
}

/** Waits until the chat has decided about its opening, any opening it announced has run, and no turn is streaming. */
export async function chatIsFree(page, label) {
  const chat = watchChat(page)
  const deadline = Date.now() + 30_000
  let freeSince = null
  while (Date.now() < deadline) {
    // The app opens once per conversation: a second read that says `shouldOpen` for a conversation it already
    // opened starts nothing. An announcement no turn followed within five seconds is such a read.
    if (chat.openingAnnouncedAt !== null && Date.now() - chat.openingAnnouncedAt > 5_000) chat.openingAnnouncedAt = null
    const free = chat.readingOpening === 0 && chat.openingAnnouncedAt === null && chat.turnsRunning === 0
    if (!free) freeSince = null
    else if (freeSince === null) freeSince = Date.now()
    // Free for a moment, not for an instant: the read of the opening follows the read of the session.
    else if (Date.now() - freeSince >= 500) return
    await page.waitForTimeout(50)
  }
  fail(`${label}: the chat did not become free within 30 s (opening being read: ${chat.readingOpening}, opening announced: ${chat.openingAnnouncedAt !== null}, turns streaming: ${chat.turnsRunning})`)
}

