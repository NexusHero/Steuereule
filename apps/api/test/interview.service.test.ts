import { asCents } from '@steuereule/core'
// Fast, no-DB unit tier (ADR-0004): InterviewService against FakeInterviewAnswerRepository
// + FakeAuditRepository. Mirrors profile.service.test.ts/cockpit.service.test.ts.
//
// The full HTTP + real-account-session + real-Postgres proof (guest vs. account wiring,
// ciphertext at rest, TaxYear.openItems) lives in
// test/acceptance/req-015-minimal-gate.test.ts — a genuine better-auth session is something
// this fast tier has no honest way to fabricate. The ADR-0045 guest split itself (which
// entries a guest may use) is pure service logic and is covered below. This file
// covers the admission logic (#318 P2) and response shapes at the service layer, where
// a real Postgres round-trip buys nothing extra.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GATE_ACKNOWLEDGED } from '@steuereule/core'
import { AuditService } from '../src/audit/audit.service.js'
import { GuestCannotUseThisEndpointError } from '../src/common/account-required.error.js'
import { InvalidAnswerValueError, InterviewService, UnreachableAnswerError } from '../src/interview/interview.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'

const USER_ID = 'user-1'
const TAX_YEAR = 2026

describe('InterviewService', () => {
  let repository: FakeInterviewAnswerRepository
  let auditRepository: FakeAuditRepository
  let service: InterviewService

  beforeEach(() => {
    repository = new FakeInterviewAnswerRepository()
    auditRepository = new FakeAuditRepository()
    service = new InterviewService(repository, new AuditService(auditRepository))
  })

  describe('getState', () => {
    it('a fresh tax year opens with the job question and 3 open items, empty answers', async () => {
      const state = await service.getState(USER_ID, TAX_YEAR)

      expect(state).toEqual({ answers: {}, nextStep: { kind: 'question', id: 'job' }, openItems: 4 })
    })

    it('reports the most recently updated interview field without copying its value or timestamp', async () => {
      vi.spyOn(repository, 'findAllForUserAndYear').mockResolvedValueOnce([
        { questionId: 'spenden-betrag', value: asCents(18000), updatedAt: new Date('2026-03-01') },
        { questionId: 'job', value: 'Angestellt', updatedAt: new Date('2026-02-01') },
      ])
      const state = await service.getState(USER_ID, TAX_YEAR)
      expect(state.lastQuestionId).toBe('spenden-betrag')
      expect(state).not.toHaveProperty('updatedAt')
    })

    it('does not append a READ audit entry when there is nothing to read yet', async () => {
      await service.getState(USER_ID, TAX_YEAR)
      expect(auditRepository.all()).toEqual([])
    })

    it('reflects stored answers into nextStep/openItems, and appends a READ audit entry', async () => {
      repository.seed(USER_ID, TAX_YEAR, { job: 'Angestellt' })

      const state = await service.getState(USER_ID, TAX_YEAR)

      expect(state).toEqual({
        answers: { job: 'Angestellt' },
        nextStep: { kind: 'question', id: 'ausland' },
        openItems: 3,
      })
      expect(auditRepository.all()).toMatchObject([{ userId: USER_ID, action: 'READ', resource: 'interview' }])
    })

    it('is scoped strictly to userId and steuerjahr — never leaks another user’s or year’s answers', async () => {
      repository.seed('someone-else', TAX_YEAR, { job: 'Selbstständig' })
      repository.seed(USER_ID, 2025, { job: 'Selbstständig' })

      const state = await service.getState(USER_ID, TAX_YEAR)

      expect(state).toEqual({ answers: {}, nextStep: { kind: 'question', id: 'job' }, openItems: 4 })
    })
  })

  describe('postAnswer — #318 P2, the server’s admission check', () => {
    it('admits and persists a reachable, valid answer, returning the next step and updated openItems', async () => {
      const result = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'job', value: 'Angestellt' })

      expect(result).toEqual({ nextStep: { kind: 'question', id: 'ausland' }, openItems: 3 })
      await expect(repository.findAllForUserAndYear(USER_ID, TAX_YEAR)).resolves.toEqual([
        { questionId: 'job', value: 'Angestellt' },
      ])
    })

    // The WRITE audit entry is appended inside the real repository's own atomic
    // transaction (mirrors ProfileRepository.upsert — see
    // PrismaInterviewAnswerRepository.write's comment), not by InterviewService/
    // AuditService here, so FakeInterviewAnswerRepository has nothing to assert at
    // this tier. Proven against real Postgres in
    // test/acceptance/req-015-minimal-gate.test.ts instead.

    it('REJECTS an answer for a step not yet reached (409) and writes nothing', async () => {
      // No `job` answered yet — `ausland` was never offered.
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ausland', value: 'Nein' }),
      ).rejects.toBeInstanceOf(UnreachableAnswerError)

      await expect(repository.findAllForUserAndYear(USER_ID, TAX_YEAR)).resolves.toEqual([])
      expect(repository.writes).toEqual([])
      expect(auditRepository.all()).toEqual([])
    })

    it('REJECTS a value outside the accepted set for a reachable step (400) and writes nothing', async () => {
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'job', value: 'Freiberuflich' }),
      ).rejects.toBeInstanceOf(InvalidAnswerValueError)

      expect(repository.writes).toEqual([])
    })

    it('REJECTS an entirely unknown questionId (409 — never reachable) and writes nothing', async () => {
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'not-a-real-step', value: 'anything' }),
      ).rejects.toBeInstanceOf(UnreachableAnswerError)

      expect(repository.writes).toEqual([])
    })

    // CodeQL #129: the questionId becomes a key of the answers; only a known step may.
    it('REJECTS a questionId named like an Object member and writes nothing', async () => {
      for (const questionId of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
        await expect(service.postAnswer(USER_ID, TAX_YEAR, { questionId, value: 'ja' })).rejects.toBeInstanceOf(UnreachableAnswerError)
      }
      expect(repository.writes).toEqual([])
      expect(({} as Record<string, unknown>).ja).toBeUndefined()
    })

    it('REJECTS everything behind a terminal gate, even the acknowledged gate itself again', async () => {
      repository.seed(USER_ID, TAX_YEAR, { job: 'Selbstständig', gewerbe: GATE_ACKNOWLEDGED })

      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ausland', value: 'Nein' }),
      ).rejects.toBeInstanceOf(UnreachableAnswerError)
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'kinder', value: 'Nein' }),
      ).rejects.toBeInstanceOf(UnreachableAnswerError)

      expect(repository.writes).toEqual([])
    })

    it('admits the Gewerbe gate acknowledgement for a self-employed answer, and it stays a full stop after', async () => {
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'job', value: 'Selbstständig' })

      const acknowledged = await service.postAnswer(USER_ID, TAX_YEAR, {
        questionId: 'gewerbe',
        value: GATE_ACKNOWLEDGED,
      })
      // Still the gate — a terminal gate is returned forever (ADR-0033).
      expect(acknowledged).toEqual({ nextStep: { kind: 'gate', id: 'gewerbe' }, openItems: 0 })

      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ausland', value: 'Nein' }),
      ).rejects.toBeInstanceOf(UnreachableAnswerError)
    })

    it('“Beides” passes the Gewerbe gate and continues to the rest of the interview', async () => {
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'job', value: 'Beides' })
      const acknowledged = await service.postAnswer(USER_ID, TAX_YEAR, {
        questionId: 'gewerbe',
        value: GATE_ACKNOWLEDGED,
      })
      expect(acknowledged).toEqual({ nextStep: { kind: 'question', id: 'ausland' }, openItems: 3 })

      const result = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ausland', value: 'Nein' })
      expect(result).toEqual({ nextStep: { kind: 'question', id: 'kinder' }, openItems: 2 })
    })

    it('the CH-only gate opens on “In ein anderes Land” and, once acknowledged, carries on to kinder', async () => {
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'job', value: 'Angestellt' })
      const gate = await service.postAnswer(USER_ID, TAX_YEAR, {
        questionId: 'ausland',
        value: 'In ein anderes Land',
      })
      expect(gate).toEqual({ nextStep: { kind: 'gate', id: 'ch-only' }, openItems: 2 })

      const acknowledged = await service.postAnswer(USER_ID, TAX_YEAR, {
        questionId: 'ch-only',
        value: GATE_ACKNOWLEDGED,
      })
      expect(acknowledged).toEqual({ nextStep: { kind: 'question', id: 'kinder' }, openItems: 2 })
    })

    it('re-answering an already-answered, still-reachable question is idempotent (back navigation)', async () => {
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'job', value: 'Angestellt' })
      const result = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'job', value: 'Rente' })

      expect(result).toEqual({ nextStep: { kind: 'question', id: 'ausland' }, openItems: 3 })
      await expect(repository.findAllForUserAndYear(USER_ID, TAX_YEAR)).resolves.toEqual([
        { questionId: 'job', value: 'Rente' },
      ])
    })

    it('answering all four questions reaches done, with openItems 0 — the Familienstand comes last (ADR-0054)', async () => {
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'job', value: 'Angestellt' })
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ausland', value: 'Nein' })
      const afterChildren = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'kinder', value: 'Nein' })
      expect(afterChildren).toEqual({ nextStep: { kind: 'question', id: 'familienstand' }, openItems: 1 })
      const married = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'familienstand', value: 'Verheiratet' })
      // ADR-0088: a married user is asked what Person B does.
      expect(married).toEqual({ nextStep: { kind: 'question', id: 'partner-job' }, openItems: 1 })
      const result = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'partner-job', value: 'Rente' })

      expect(result).toEqual({ nextStep: { kind: 'done' }, openItems: 0 })
    })

    it('is scoped strictly to userId — one user’s answers never admit another’s path', async () => {
      repository.seed('someone-else', TAX_YEAR, { job: 'Angestellt' })

      // USER_ID has answered nothing, so `ausland` must still be unreachable for them,
      // even though "someone-else" has already answered `job`.
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ausland', value: 'Nein' }),
      ).rejects.toBeInstanceOf(UnreachableAnswerError)
    })
  })

  describe('postAnswer — Grenzgänger-CH entry (segment-ch, ADR-013/036) on the same engine', () => {
    it('admits ch-wohnsitz as the CH entry’s first question and returns the CH next step, without touching the Minimal-Gate’s openItems', async () => {
      const result = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ch-wohnsitz', value: 'Deutschland' })

      // Entry-scoped openItems (union with ticket 08's semantics): 1 of 2 segment-ch questions
      // answered → 1 remaining. The Minimal-Gate's own count stays untouched (see the repository
      // write below — openItems is the Minimal-Gate projection, unchanged by CH answers).
      expect(result).toEqual({ nextStep: { kind: 'question', id: 'ch-nichtrueckkehrtage' }, openItems: 1 })
      await expect(repository.findAllForUserAndYear(USER_ID, TAX_YEAR)).resolves.toEqual([
        { questionId: 'ch-wohnsitz', value: 'Deutschland' },
      ])
    })

    it('rejects (409) ch-nichtrueckkehrtage before ch-wohnsitz is answered — order is enforced, not just client-shown', async () => {
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ch-nichtrueckkehrtage', value: '20' }),
      ).rejects.toBeInstanceOf(UnreachableAnswerError)

      expect(repository.writes).toEqual([])
    })

    it('rejects (400) a value outside the accepted set for ch-wohnsitz', async () => {
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ch-wohnsitz', value: 'Frankreich' }),
      ).rejects.toBeInstanceOf(InvalidAnswerValueError)

      expect(repository.writes).toEqual([])
    })

    it('rejects (400) a non-integer for ch-nichtrueckkehrtage (its integer form, D5)', async () => {
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ch-wohnsitz', value: 'Deutschland' })
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ch-nichtrueckkehrtage', value: 'sieben' }),
      ).rejects.toBeInstanceOf(InvalidAnswerValueError)
    })

    it('the CH entry reaches done after both answers, independent of the Minimal-Gate', async () => {
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ch-wohnsitz', value: 'Schweiz' })
      const result = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ch-nichtrueckkehrtage', value: '0' })

      expect(result).toEqual({ nextStep: { kind: 'done' }, openItems: 0 })
      await expect(repository.findAllForUserAndYear(USER_ID, TAX_YEAR)).resolves.toEqual([
        { questionId: 'ch-wohnsitz', value: 'Schweiz' },
        { questionId: 'ch-nichtrueckkehrtage', value: '0' },
      ])
    })
  })

  describe('postAnswer — the tax classes of a couple who both earn wages (#651)', () => {
    async function married(partnerJob: string): Promise<void> {
      for (const [questionId, value] of [['job', 'Angestellt'], ['ausland', 'Nein'], ['kinder', 'Nein'], ['familienstand', 'Verheiratet'], ['partner-job', partnerJob]] as const) {
        await service.postAnswer(USER_ID, TAX_YEAR, { questionId, value })
      }
    }

    it('admits „steuerklassen“ once both spouses are employed, and the entry is done after it', async () => {
      await married('Angestellt')
      const result = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'steuerklassen', value: 'III/V' })
      expect(result.nextStep).toEqual({ kind: 'done' })
      await expect(service.getState(USER_ID, TAX_YEAR, 'steuerklassen')).resolves.toMatchObject({ answers: { steuerklassen: 'III/V' } })
    })

    it('refuses it (409) when the spouse has no wage, and a value outside the four combinations (400)', async () => {
      await married('Nicht berufstätig')
      await expect(service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'steuerklassen', value: 'IV/IV' })).rejects.toBeInstanceOf(UnreachableAnswerError)
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'partner-job', value: 'Angestellt' })
      await expect(service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'steuerklassen', value: 'II/II' })).rejects.toBeInstanceOf(InvalidAnswerValueError)
    })
  })

  describe('postAnswer — Segment 2 stays NOT admitted server-side (the allowlist, not `entryForStep`)', () => {
    // `entryForStep` is generic over every entry in core, so WITHOUT the ADMITTED_ENTRY_IDS
    // allowlist a Segment-2 id would slip through on the same endpoint. This pins the actual
    // admission boundary: Segment 2 remains "declared, not yet admitted server-side — that is
    // R2's job" (packages/core/src/interview.ts header), refused here with 409 and no row write.
    it('rejects (409) a Segment-2 id (partner) and writes nothing', async () => {
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'partner', value: 'Ja' }),
      ).rejects.toBeInstanceOf(UnreachableAnswerError)

      expect(repository.writes).toEqual([])
      await expect(repository.findAllForUserAndYear(USER_ID, TAX_YEAR)).resolves.toEqual([])
    })

    it('admits the training question of the Strom selection, and its costs only after „Ja“ (ADR-0089)', async () => {
      await expect(service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'fortbildung-kosten', value: asCents(80000) })).rejects.toBeInstanceOf(UnreachableAnswerError)
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'fortbildung', value: 'Ja' })
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'fortbildung-kosten', value: asCents(80000) })
      expect(repository.writes.map((w) => `${w.questionId}=${w.value}`)).toEqual(['fortbildung=Ja', 'fortbildung-kosten=80000'])
      // The rest of Segment 2 stays closed.
      await expect(service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'homeoffice', value: 'Nie' })).rejects.toBeInstanceOf(UnreachableAnswerError)
    })

    it('rejects (409) a Segment-2 follow-up id (kap-depot) and writes nothing', async () => {
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'kap-depot', value: 'Krypto' }),
      ).rejects.toBeInstanceOf(UnreachableAnswerError)

      expect(repository.writes).toEqual([])
    })
  })

  describe('ADR-0045 — guests may use the Minimal-Gate only', () => {
    it('a guest reads and answers the Minimal-Gate exactly like an account', async () => {
      await expect(service.getState(USER_ID, TAX_YEAR, undefined, 'guest')).resolves.toEqual({
        answers: {},
        nextStep: { kind: 'question', id: 'job' },
        openItems: 4,
      })
      await expect(service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'job', value: 'Angestellt' }, 'guest')).resolves.toEqual({
        nextStep: { kind: 'question', id: 'ausland' },
        openItems: 3,
      })
    })

    it('a guest is refused any other catalogue entry on GET, before storage is read', async () => {
      await expect(service.getState(USER_ID, TAX_YEAR, 'lebenslagen', 'guest')).rejects.toBeInstanceOf(GuestCannotUseThisEndpointError)
      expect(auditRepository.all()).toEqual([])
    })

    it('a guest is refused a write to any other catalogue entry, and nothing is persisted', async () => {
      repository.seed(USER_ID, TAX_YEAR, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein' })
      await expect(service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'dhf', value: 'Nein' }, 'guest')).rejects.toBeInstanceOf(
        GuestCannotUseThisEndpointError,
      )
      const state = await service.getState(USER_ID, TAX_YEAR)
      expect(state.answers).toEqual({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein' })
    })

    it('an unknown entry is still a 400 for a guest, not masked as a 401', async () => {
      await expect(service.getState(USER_ID, TAX_YEAR, 'nope', 'guest')).rejects.toThrow('is not a known catalogue entry')
    })
  })

  describe('Berufsprofil — the occupation group for the owl\'s profession tips', () => {
    it('admits the occupation group for an account, without touching the Minimal-Gate', async () => {
      const result = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'beruf', value: 'IT & Software' })
      expect(result.nextStep).toEqual({ kind: 'done' })
      expect((await repository.findAllForUserAndYear(USER_ID, TAX_YEAR)).map((r) => r.questionId)).toEqual(['beruf'])
    })

    it('keeps it for accounts — a guest is turned away (ADR-0045)', async () => {
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'beruf', value: 'IT & Software' }, 'guest'),
      ).rejects.toBeInstanceOf(GuestCannotUseThisEndpointError)
    })

    it('rejects a value outside the occupation groups', async () => {
      await expect(service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'beruf', value: 'Astronaut' })).rejects.toBeInstanceOf(
        InvalidAnswerValueError,
      )
    })
  })

  describe('AMOUNT_LATER allowlist (#443 Slice 2)', () => {
    it('accepts spaeter for spenden-betrag and keeps later steps reachable', async () => {
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'spenden', value: 'Ja' })
      const next = await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'spenden-betrag', value: 'spaeter' })
      expect(next).toEqual({ nextStep: { kind: 'question', id: 'kv-pv' }, openItems: 2 })
    })

    it('rejects (400) spaeter for a non-allowlisted integer step (abfindung-betrag & ch-nichtrueckkehrtage)', async () => {
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'dhf', value: 'Nein' })
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'umzug', value: 'Nein' })
      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'abfindung', value: 'Ja' })
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'abfindung-betrag', value: 'spaeter' }),
      ).rejects.toBeInstanceOf(InvalidAnswerValueError)

      await service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ch-wohnsitz', value: 'Deutschland' })
      await expect(
        service.postAnswer(USER_ID, TAX_YEAR, { questionId: 'ch-nichtrueckkehrtage', value: 'spaeter' }),
      ).rejects.toBeInstanceOf(InvalidAnswerValueError)
    })
  })
})
