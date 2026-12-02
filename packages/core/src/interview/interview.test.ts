import { describe, expect, it } from 'vitest'
import { buildStepIndex, ENTRIES, entryForStep, GATE_ACKNOWLEDGED, isReachable, isReachableFor, isValidAnswer, LATER_ALLOWED_STEPS, laterAmountSteps, nextStep, nextStepFor, QUESTIONS, remainingSteps, remainingStepsFor, type CatalogueEntry, type QuestionDeclaration } from './interview'
import { AMOUNT_LATER, amountFromAnswer, JOB_VALUES, type Answers, type EntryStepId, type Step, type StepId } from '../domains/answers'

// REQ-015 / #318 / #321 — the trap this suite exists to avoid is named in #318's ticket: a test
// that asserts THAT a next step appears rather than WHICH one. Such a test stays green when the
// branch is completely wrong. Every case below names the identity of the step. (#321 has no REQ
// id of its own yet — that is Suhay's to create once the ticket is refined, ADR-0025 — so it is
// cited by issue number alone, review F7.)
//
// Red paths (ADR-0021 — a control is only a control if it can fail):
//  - P1: remove the `Selbstständig`/`Beides` entries from `QUESTIONS.job.followUps` so `job`
//        always leads straight to `ausland` → every Selbstständig/Beides row below must go red.
//        RE-RUN for #321 (ADR-0021 amendment): #318's P1 was proven against the old
//        `needsGewerbeGate` function; that function no longer exists — `job`'s gate now comes
//        from `QUESTIONS.job.followUps` alone. Confirmed red against the new shape; see this
//        PR's evidence block for the exact command and output.
//  - P2: make `isReachable`/`isReachableFor` return true unconditionally → the whole "rejects
//        what the path never offered" block must go red. RE-RUN for #321 for the same reason as
//        P1 — `isReachable` is now `isReachableFor` bound through `STEP_INDEX`, not the old
//        hand-written 3-question loop.
//  - Q1 (#321): a SECOND catalogue entry, invented in this file, built from existing question
//        ids, must be fully usable through `nextStepFor`/`isReachableFor`/`remainingStepsFor`
//        alone — no production code (ENTRIES, QUESTIONS, or the engine) is touched for it.
//  - Q4 (#321): a gate hung directly in an entry's `.steps` (bypassing the type system, exactly
//        the prototype's `Interview.jsx:14,52` defect) must be rejected by `buildStepIndex`.
//  - D3 (#321): two entries claiming the same step id must be rejected by `buildStepIndex`.
//  - D5 (#321): an integer-typed step's range check must be provably breakable.

const EMPLOYED: Answers = { job: 'Angestellt' }

describe('nextStep — the identity of the next screen (product ADR-016)', () => {
  const cases: ReadonlyArray<readonly [string, Answers, Step]> = [
    ['nothing answered yet opens with the money-source question', {}, { kind: 'question', id: 'job' }],

    // Product ADR-016's three questions, straight through.
    ['Angestellt goes to the foreign-work question', EMPLOYED, { kind: 'question', id: 'ausland' }],
    [
      'Rente goes to the foreign-work question too — it is an option, not a branch (ADR-034)',
      { job: 'Rente' },
      { kind: 'question', id: 'ausland' },
    ],

    // Gate 1 — Gewerbe (product ADR-028).
    ['Selbstständig hits the Gewerbe gate', { job: 'Selbstständig' }, { kind: 'gate', id: 'gewerbe' }],
    ['Beides hits the Gewerbe gate as well', { job: 'Beides' }, { kind: 'gate', id: 'gewerbe' }],
    [
      'Beides carries on to the foreign-work question once the gate is acknowledged',
      { job: 'Beides', gewerbe: GATE_ACKNOWLEDGED },
      { kind: 'question', id: 'ausland' },
    ],
    [
      'Selbstständig stays at the gate even after acknowledging it — it is a full stop (ADR-028)',
      { job: 'Selbstständig', gewerbe: GATE_ACKNOWLEDGED },
      { kind: 'gate', id: 'gewerbe' },
    ],

    // Gate 2 — CH-only (product ADR-016/029).
    [
      'another country hits the CH-only gate',
      { ...EMPLOYED, ausland: 'In ein anderes Land' },
      { kind: 'gate', id: 'ch-only' },
    ],
    [
      'Switzerland does not — we cover it fully (ADR-029); it asks whether there was a German job too',
      { ...EMPLOYED, ausland: 'Ja, in die Schweiz' },
      { kind: 'question', id: 'de-job' },
    ],
    [
      'a pensioner with a Swiss pension is not asked about a German job',
      { job: 'Rente', ausland: 'Ja, in die Schweiz' },
      { kind: 'question', id: 'kinder' },
    ],
    [
      'a commuter who was only in Switzerland carries on with the children',
      { ...EMPLOYED, ausland: 'Ja, in die Schweiz', 'de-job': 'Nur in der Schweiz' },
      { kind: 'question', id: 'kinder' },
    ],
    ['no foreign work does not either', { ...EMPLOYED, ausland: 'Nein' }, { kind: 'question', id: 'kinder' }],
    [
      'the CH-only gate drops the foreign part and carries on with the rest of the year',
      { ...EMPLOYED, ausland: 'In ein anderes Land', 'ch-only': GATE_ACKNOWLEDGED },
      { kind: 'question', id: 'kinder' },
    ],

    ['kinder answered asks the Familienstand', { ...EMPLOYED, ausland: 'Nein', kinder: '1 Kind' }, { kind: 'question', id: 'familienstand' }],
    ['single, all four answered is done', { ...EMPLOYED, ausland: 'Nein', kinder: '1 Kind', familienstand: 'Ledig' }, { kind: 'done' }],
    // ADR-0088: a married user is asked about Person B, so only the partner's fields that apply appear.
    ['married asks what Person B does', { ...EMPLOYED, ausland: 'Nein', kinder: '1 Kind', familienstand: 'Verheiratet' }, { kind: 'question', id: 'partner-job' }],
    ['an employed Person B is asked about Switzerland', { ...EMPLOYED, ausland: 'Nein', kinder: '1 Kind', familienstand: 'Verheiratet', 'partner-job': 'Angestellt' }, { kind: 'question', id: 'partner-ausland' }],
    ['a retired Person B ends the gate', { ...EMPLOYED, ausland: 'Nein', kinder: '1 Kind', familienstand: 'Verheiratet', 'partner-job': 'Rente' }, { kind: 'done' }],
    ['a Person B in Switzerland is asked about a German job too', { ...EMPLOYED, ausland: 'Nein', kinder: '1 Kind', familienstand: 'Verheiratet', 'partner-job': 'Angestellt', 'partner-ausland': 'Ja, in die Schweiz' }, { kind: 'question', id: 'partner-de-job' }],
    ['married with Person B answered is done', { ...EMPLOYED, ausland: 'Nein', kinder: '1 Kind', familienstand: 'Verheiratet', 'partner-job': 'Angestellt', 'partner-ausland': 'Ja, in die Schweiz', 'partner-de-job': 'Auch in Deutschland' }, { kind: 'done' }],
  ]

  it.each(cases)('%s', (_name, answers, expected) => {
    expect(nextStep(answers)).toEqual(expected)
  })

  it('is deterministic — the same answers always give the same step', () => {
    const answers: Answers = { job: 'Beides' }
    expect(nextStep(answers)).toEqual(nextStep(answers))
  })

  it('every Minimal-Gate gate follows immediately on the answer that determines it (ADR-0031 §4)', () => {
    // The design-system prototype breaks this: its Ausland gate fires on question 9 of 9
    // (Interview.jsx:14, 52). Asserted here so the ordering cannot regress into that shape.
    const determines: ReadonlyArray<readonly [StepId, Answers, Answers]> = [
      ['gewerbe', {}, { job: 'Selbstständig' }],
      ['ch-only', EMPLOYED, { ...EMPLOYED, ausland: 'In ein anderes Land' }],
    ]

    for (const [gate, before, after] of determines) {
      expect(nextStep(before)).not.toEqual({ kind: 'gate', id: gate })
      expect(nextStep(after)).toEqual({ kind: 'gate', id: gate })
    }
  })
})

type BusinessGateDecision = 'exempt' | 'gated-passable' | 'gated-terminal'

/**
 * Review F1 (#341) — `main`'s original deny-list (`job !== 'Angestellt' && job !== 'Rente'`,
 * `isTerminalGate` true only for `'Selbstständig'`) gave EVERY job value an implicit decision.
 * This Record makes that decision explicit, and — the point of this test — EXHAUSTIVE:
 * `Record<(typeof JOB_VALUES)[number], GewerbeGateDecision>` fails to compile the moment a value
 * is added to `JOB_VALUES` without a matching entry here. A missing decision is therefore a TYPE
 * ERROR (`pnpm typecheck` red, a real build break) rather than a silently-passing test — proven by
 * temporarily adding `'Werkstudent mit Gewerbe'` to `JOB_VALUES` and observing exactly that error;
 * see this PR's evidence block for the command and output, then reverted.
 */
const BUSINESS_GATE_DECISIONS: Record<(typeof JOB_VALUES)[number], BusinessGateDecision> = {
  Angestellt: 'exempt',
  Selbstständig: 'gated-terminal',
  Beides: 'gated-passable',
  Rente: 'exempt',
}

describe('Gewerbe gate default (review F1, #341) — every JOB_VALUES entry has a declared, checked decision', () => {
  it.each(JOB_VALUES.map((job) => [job, BUSINESS_GATE_DECISIONS[job]] as const))(
    'job=%s → %s',
    (job, decision) => {
      const beforeAck = nextStep({ job })
      if (decision === 'exempt') {
        expect(beforeAck).not.toEqual({ kind: 'gate', id: 'gewerbe' })
      } else {
        expect(beforeAck).toEqual({ kind: 'gate', id: 'gewerbe' })
      }

      const afterAck = nextStep({ job, gewerbe: GATE_ACKNOWLEDGED })
      if (decision === 'gated-terminal') {
        // A full stop (product ADR-028) — the gate is returned forever, ack or not.
        expect(afterAck).toEqual({ kind: 'gate', id: 'gewerbe' })
      } else {
        expect(afterAck).not.toEqual({ kind: 'gate', id: 'gewerbe' })
      }
    },
  )
})

describe('branchFor — Object.prototype keys are never "declared" (review F9, #341)', () => {
  // `decl.followUps` is a plain object literal, so `followUps['constructor'] !== undefined` is
  // true (it resolves to the inherited `Object.prototype.constructor`, not `undefined`) even
  // though `job` never declared a `'constructor'` key. Before the F9 fix that inherited value
  // (a function, not a step array) was returned as the branch and crashed the caller. These four
  // answers must instead fall through to `job`'s `defaultFollowUp` — i.e. gate, not throw.
  it.each(['constructor', 'toString', '__proto__', 'valueOf'])(
    'job=%s (an Object.prototype key, not a declared followUps key) falls through to defaultFollowUp',
    (job) => {
      expect(() => nextStep({ job })).not.toThrow()
      expect(nextStep({ job })).toEqual({ kind: 'gate', id: 'gewerbe' })
      expect(() => remainingSteps({ job })).not.toThrow()
      expect(() => isReachable({ job }, 'ausland')).not.toThrow()
    },
  )

  it('is not reachable through the endpoint today regardless — isValidAnswer and isReachable both refuse these values', () => {
    // Defense in depth, not the fix itself: `interview-answer.repository.prisma.ts` re-validates
    // every row it reads, so even if this guard were absent, no such value could be admitted or
    // replayed through the real write path. The `branchFor` fix matters because R2/R3/R4 inherit
    // the same helper for Segment-2 questions that DO get client-controlled string values.
    for (const value of ['constructor', 'toString', '__proto__', 'valueOf']) {
      expect(isValidAnswer('job', value)).toBe(false)
      expect(isReachable({}, value as StepId)).toBe(false)
    }
  })
})

describe('isValidAnswer — the QUESTIONS lookup must not treat an Object.prototype key as declared (review F11, #341)', () => {
  // F9's exact mistake, thirty lines down, `===` instead of `!==`: `QUESTIONS` is a plain object
  // literal too, so `QUESTIONS['constructor']` etc. resolve to an inherited `Object.prototype`
  // member instead of `undefined` — the OLD `decl === undefined` guard never fired for these
  // `step` values, so `isAccepted(decl.form, ...)` read `.kind` off `undefined` and threw instead
  // of returning `false` for an unknown step. Unlike F9 this is on `isValidAnswer`'s READ-path
  // guard (`interview-answer.repository.prisma.ts`'s integrity check has no reachability check in
  // front of it), not only the write path's `nextStep`/`isReachable`.
  it.each(['constructor', 'toString', '__proto__', 'valueOf', 'hasOwnProperty'])(
    'step=%s (an Object.prototype key, not a declared QUESTIONS key) is rejected, not thrown',
    (step) => {
      expect(() => isValidAnswer(step as EntryStepId, GATE_ACKNOWLEDGED)).not.toThrow()
      expect(isValidAnswer(step as EntryStepId, GATE_ACKNOWLEDGED)).toBe(false)
    },
  )
})

describe('isReachable — the server admission check (#318 P2)', () => {
  it('accepts the step the user is actually standing on', () => {
    expect(isReachable({}, 'job')).toBe(true)
    expect(isReachable(EMPLOYED, 'ausland')).toBe(true)
    expect(isReachable({ ...EMPLOYED, ausland: 'Nein' }, 'kinder')).toBe(true)
  })

  it('rejects a step the user has not reached yet', () => {
    expect(isReachable({}, 'ausland')).toBe(false)
    expect(isReachable({}, 'kinder')).toBe(false)
  })

  it('rejects an answer smuggled in without the answers that lead to it', () => {
    // No `job`, so `ausland` was never offered — yet the payload claims to answer `kinder`.
    expect(isReachable({ ausland: 'Nein' }, 'kinder')).toBe(false)
  })

  it('rejects everything behind a terminal gate', () => {
    // The sharpest case: a self-employed user cannot write ANY further answer, acknowledged
    // gate or not. Without this, the Gewerbe gate is a screen and not a control.
    expect(isReachable({ job: 'Selbstständig' }, 'ausland')).toBe(false)
    expect(isReachable({ job: 'Selbstständig', gewerbe: GATE_ACKNOWLEDGED }, 'ausland')).toBe(false)
    expect(isReachable({ job: 'Selbstständig', gewerbe: GATE_ACKNOWLEDGED }, 'kinder')).toBe(false)
  })

  it('requires a passable gate to be acknowledged before what follows it', () => {
    expect(isReachable({ job: 'Beides' }, 'ausland')).toBe(false)
    expect(isReachable({ job: 'Beides', gewerbe: GATE_ACKNOWLEDGED }, 'ausland')).toBe(true)
  })

  it('accepts a gate only on the path that actually opens it', () => {
    expect(isReachable({ ...EMPLOYED, ausland: 'In ein anderes Land' }, 'ch-only')).toBe(true)
    expect(isReachable({ ...EMPLOYED, ausland: 'Nein' }, 'ch-only')).toBe(false)
    expect(isReachable(EMPLOYED, 'gewerbe')).toBe(false)
  })

  it('rejects anything once the interview is done', () => {
    const finished: Answers = { ...EMPLOYED, ausland: 'Nein', kinder: 'Nein' }
    expect(isReachable(finished, 'gewerbe')).toBe(false)
  })

  it('rejects a step that belongs to no declared entry at all (D3 — unknown ids are simply unreachable)', () => {
    expect(isReachable({}, 'vermietung' as StepId)).toBe(false)
  })

  it('is bound to the Minimal-Gate only — a Segment-2 id is never reachable through THIS function', () => {
    // Deliberate (see interview.ts's header comment): `isReachable` stays byte-identical to
    // #318, scoped to `ENTRIES['minimal-gate']`. A Segment-2 id is not even a valid `StepId`
    // here, so this can only be reached via an unsafe cast — exactly the shape
    // `interview.service.ts` uses today, and this proves it still resolves to false, not to a
    // silently-admitted Segment-2 write through the Segment-1 endpoint.
    expect(isReachable({}, 'partner' as StepId)).toBe(false)
    expect(isReachable({}, 'homeoffice' as StepId)).toBe(false)
  })
})

describe('entryForStep + isReachableFor (D3) — the cross-entry derivation R2 opts into explicitly', () => {
  it('derives the owning entry from a bare step id, for both Segment-1 and Segment-2 ids', () => {
    expect(entryForStep('job')).toBe('minimal-gate')
    expect(entryForStep('gewerbe')).toBe('minimal-gate')
    expect(entryForStep('partner')).toBe('segment-2')
    expect(entryForStep('krypto-gate')).toBe('einkuenfte')
    expect(entryForStep('vermietung' as EntryStepId)).toBeUndefined()
  })

  it('composes with isReachableFor to admit a Segment-2 write without a client-supplied scope', () => {
    const admit = (answers: Answers, target: EntryStepId): boolean => {
      const entryId = entryForStep(target)
      return entryId !== undefined && isReachableFor(ENTRIES[entryId], answers, target)
    }
    expect(admit({}, 'partner')).toBe(true)
    // Segment 2 is order-free since the Strom (ADR-0089): each top-level question stands alone,
    // a follow-up still needs its question (Fortbildung → Kosten).
    expect(admit({}, 'homeoffice')).toBe(true)
    expect(admit({}, 'fortbildung-kosten')).toBe(false)
    expect(admit({ fortbildung: 'Ja' }, 'fortbildung-kosten')).toBe(true)
  })
})

describe('isValidAnswer', () => {
  it('accepts the values product ADR-016/034 define', () => {
    expect(isValidAnswer('job', 'Rente')).toBe(true)
    expect(isValidAnswer('ausland', 'In ein anderes Land')).toBe(true)
    expect(isValidAnswer('kinder', '2 oder mehr')).toBe(true)
  })

  it('rejects a value outside the option set', () => {
    expect(isValidAnswer('job', 'Freiberuflich')).toBe(false)
    expect(isValidAnswer('kinder', '3')).toBe(false)
  })

  it('accepts only the acknowledgement on a gate', () => {
    expect(isValidAnswer('gewerbe', GATE_ACKNOWLEDGED)).toBe(true)
    expect(isValidAnswer('ch-only', GATE_ACKNOWLEDGED)).toBe(true)
    expect(isValidAnswer('gewerbe', 'Angestellt')).toBe(false)
  })

  it('rejects an entirely unknown step id', () => {
    expect(isValidAnswer('vermietung' as StepId, 'Ja')).toBe(false)
  })

  it('rejects the acknowledgement value too, for an unknown step id (review F4, #341)', () => {
    // #318's `isValidAnswer` ended `return value === GATE_ACKNOWLEDGED`, so ANY unknown step id
    // accepted `'weiter'` — a real hole this PR closes but did not originally prove. The existing
    // case above (using `'Ja'`) cannot distinguish the two shapes: `'Ja' !== GATE_ACKNOWLEDGED`
    // makes it `false` under BOTH. This one can — proven by reverting this line to #318's shape
    // and observing it go red; see this PR's evidence block.
    expect(isValidAnswer('vermietung' as StepId, GATE_ACKNOWLEDGED)).toBe(false)
  })

  describe('D5 — the integer value form (#321: weg, tage)', () => {
    it('accepts an in-range integer literal', () => {
      expect(isValidAnswer('weg', '0')).toBe(true)
      expect(isValidAnswer('weg', '28')).toBe(true)
      expect(isValidAnswer('weg', '999')).toBe(true)
      expect(isValidAnswer('tage', '260')).toBe(true)
    })

    it('rejects a value outside the declared range', () => {
      expect(isValidAnswer('weg', '1000')).toBe(false)
      expect(isValidAnswer('weg', '-1')).toBe(false)
      expect(isValidAnswer('tage', '367')).toBe(false)
    })

    it('rejects anything that is not a plain base-10 integer literal', () => {
      expect(isValidAnswer('weg', '28km')).toBe(false)
      expect(isValidAnswer('weg', '28.5')).toBe(false)
      expect(isValidAnswer('weg', '')).toBe(false)
      expect(isValidAnswer('weg', ' 28')).toBe(false)
      expect(isValidAnswer('weg', '+28')).toBe(false)
      expect(isValidAnswer('weg', '028')).toBe(false)
    })

    // ADR-0021 — proving this is provably breakable, not merely present. Corrupting the range
    // check (`n >= form.min && n <= form.max` weakened to always `true`) makes the
    // out-of-range case above pass when it must fail — i.e. the preceding
    // 'rejects a value outside the declared range' test goes red. Confirmed manually; see this
    // PR's evidence block for the exact mutation and output.
  })
})

describe('remainingSteps — what TaxYear.openItems is written from (Minimal-Gate)', () => {
  it('counts the questions still to answer', () => {
    expect(remainingSteps({})).toBe(4)
    expect(remainingSteps(EMPLOYED)).toBe(3)
    expect(remainingSteps({ ...EMPLOYED, ausland: 'Nein' })).toBe(2)
    expect(remainingSteps({ ...EMPLOYED, ausland: 'Nein', kinder: 'Nein' })).toBe(1)
    expect(remainingSteps({ ...EMPLOYED, ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })).toBe(0)
  })

  it('does not count gates — a gate is something we tell the user, not something we await', () => {
    expect(remainingSteps({ job: 'Beides', gewerbe: GATE_ACKNOWLEDGED })).toBe(3)
  })

  it('is zero behind a terminal gate — an honest zero, not a finished one', () => {
    expect(remainingSteps({ job: 'Selbstständig' })).toBe(0)
  })

  it('is zero behind a terminal gate even before the gate itself is answered', () => {
    // job alone already determines the terminal branch — ausland/kinder can never be reached,
    // so they must not be counted as "still to answer" either.
    expect(remainingSteps({ job: 'Selbstständig' })).toBe(0)
  })
})

// ------------------------------------------------------------------------------------------
// #321 — Segment 2, through the SAME engine (ADR-0031 §3 / §4)
// ------------------------------------------------------------------------------------------

describe('Segment 2 (#321) — same engine, entry-derived answers, over ENTRIES["segment-2"]', () => {
  const entry = ENTRIES['segment-2']
  // einkuenfte moved into its own catalogue entry (the masks for Kapital/Vermietung need it); the branch
  // logic below is unchanged and the base answers are simply ignored by it.
  const incomeEntry = ENTRIES.einkuenfte

  it('opens with partner, straight through the five base questions when nothing branches', () => {
    expect(nextStepFor(entry, {})).toEqual({ kind: 'question', id: 'partner' })
    expect(nextStepFor(entry, { partner: 'Nein' })).toEqual({ kind: 'question', id: 'homeoffice' })
    expect(remainingStepsFor(entry, {})).toBe(5)
    expect(remainingStepsFor(entry, { partner: 'Nein' })).toBe(4)
  })

  it('Q2 — einkuenfte: Kapitalerträge opens kap-depot, identity of the step, not merely its existence', () => {
    const answers: Answers = {
      partner: 'Nein',
      homeoffice: 'Nie',
      weg: '0',
      tage: '200',
      fortbildung: 'Nein',
      einkuenfte: 'Kapitalerträge',
    }
    expect(nextStepFor(incomeEntry, answers)).toEqual({ kind: 'question', id: 'kap-depot' })
  })

  it('Q2 — einkuenfte: Vermietung opens vermietung-art, not kap-depot', () => {
    const answers: Answers = {
      partner: 'Nein',
      homeoffice: 'Nie',
      weg: '0',
      tage: '200',
      fortbildung: 'Nein',
      einkuenfte: 'Vermietung',
    }
    expect(nextStepFor(incomeEntry, answers)).toEqual({ kind: 'question', id: 'vermietung-art' })
  })

  it('Q2 — einkuenfte: Nein opens neither branch — straight to done', () => {
    const answers: Answers = {
      partner: 'Nein',
      homeoffice: 'Nie',
      weg: '0',
      tage: '200',
      fortbildung: 'Nein',
      einkuenfte: 'Nein',
    }
    expect(nextStepFor(incomeEntry, answers)).toEqual({ kind: 'done' })
    expect(remainingStepsFor(incomeEntry, answers)).toBe(0)
  })

  it('Q2 — einkuenfte: Beides opens BOTH branches, in a fixed order (kap-depot first)', () => {
    const answered: Answers = {
      partner: 'Nein',
      homeoffice: 'Nie',
      weg: '0',
      tage: '200',
      fortbildung: 'Nein',
      einkuenfte: 'Beides',
    }
    expect(nextStepFor(incomeEntry, answered)).toEqual({ kind: 'question', id: 'kap-depot' })
    // Both are already-certain future obligations regardless of asking order — remainingSteps
    // must count BOTH, not just the one nextStep happens to show first.
    expect(remainingStepsFor(incomeEntry, answered)).toBe(2)

    const kapAnswered: Answers = { ...answered, 'kap-depot': 'Deutscher Broker' }
    expect(nextStepFor(incomeEntry, kapAnswered)).toEqual({ kind: 'question', id: 'vermietung-art' })
    expect(remainingStepsFor(incomeEntry, kapAnswered)).toBe(1)
  })

  // The five base questions, fully answered, harmlessly — the common prefix every branch
  // below needs before `einkuenfte` (and anything past it) is reachable at all: `isReachableFor`
  // replays the WHOLE path from empty, same as #318's P2, not just the single triggering answer.
  const BASE_ANSWERED: Answers = { partner: 'Nein', homeoffice: 'Nie', weg: '0', tage: '200', fortbildung: 'Nein' }

  it('Q3 — the crypto gate is server-side: kap-depot: Krypto is reachable, krypto-gate only after it', () => {
    const beforeKap: Answers = { ...BASE_ANSWERED, einkuenfte: 'Kapitalerträge' }
    expect(isReachableFor(incomeEntry, beforeKap, 'krypto-gate')).toBe(false)

    const afterKap: Answers = { ...beforeKap, 'kap-depot': 'Krypto' }
    expect(isReachableFor(incomeEntry, afterKap, 'krypto-gate')).toBe(true)

    // passability — every base step answered, so acknowledging the gate ends the walk
    // (review F12 — F8's `fortbildung`-omitted form never reached this branch at all: `walk`
    // returns on the first unanswered id, and `fortbildung` sits before `einkuenfte` in
    // `ENTRIES['segment-2'].steps`, so removing it made the assertion pass independent of
    // krypto-gate's own passability).
    const acknowledged: Answers = { ...afterKap, 'krypto-gate': GATE_ACKNOWLEDGED }
    expect(nextStepFor(incomeEntry, acknowledged)).toEqual({ kind: 'done' })

    // resumption — 'Beides' opens BOTH branches in fixed order, so a resolved krypto-gate
    // must carry on into vermietung-art. This is the only fixture in this entry where a
    // step genuinely follows a resolved gate; einkuenfte is last, so `done` above cannot
    // prove it and this case must.
    const bothBranches: Answers = {
      ...BASE_ANSWERED,
      einkuenfte: 'Beides',
      'kap-depot': 'Krypto',
      'krypto-gate': GATE_ACKNOWLEDGED,
    }
    expect(nextStepFor(incomeEntry, bothBranches)).toEqual({ kind: 'question', id: 'vermietung-art' })
  })

  it('Q3 — the sale/furnished-short-term gate is server-side: vermietung-gate only after vermietung-art: Verkauf oder möbliert', () => {
    const before: Answers = { ...BASE_ANSWERED, einkuenfte: 'Vermietung' }
    expect(isReachableFor(incomeEntry, before, 'vermietung-gate')).toBe(false)

    const after: Answers = { ...before, 'vermietung-art': 'Verkauf oder möbliert' }
    expect(isReachableFor(incomeEntry, after, 'vermietung-gate')).toBe(true)
    // Not reachable at all when a non-gating vermietung-art answer was given instead.
    const simple: Answers = { ...before, 'vermietung-art': 'Einfach' }
    expect(isReachableFor(incomeEntry, simple, 'vermietung-gate')).toBe(false)

    // passability — every base step answered, so acknowledging the gate ends the walk
    // (review F12 — this gate had the same unproven-passability hole as krypto-gate's F8,
    // undetected because this case never asserted post-acknowledgement behaviour at all).
    const acknowledgedRental: Answers = { ...after, 'vermietung-gate': GATE_ACKNOWLEDGED }
    expect(nextStepFor(incomeEntry, acknowledgedRental)).toEqual({ kind: 'done' })
  })

  it('Q5 — leaving the entry mid-way and returning: answers already given persist and remain reachable', () => {
    const partial: Answers = { partner: 'Ja', homeoffice: 'Fast immer' }
    expect(nextStepFor(entry, partial)).toEqual({ kind: 'question', id: 'weg' })
    expect(isReachableFor(entry, partial, 'partner')).toBe(true)
    expect(isReachableFor(entry, partial, 'homeoffice')).toBe(true)
    expect(remainingStepsFor(entry, partial)).toBe(3)
  })
})

// ------------------------------------------------------------------------------------------
// #321 Q1 — the catalogue seam itself: a THIRD entry, invented right here, using nothing but
// the exported generic engine and existing question ids. No production code (ENTRIES,
// QUESTIONS, ENGINE) is touched for this test to pass — that is the whole point (ADR-0031 §3).
// ------------------------------------------------------------------------------------------

describe('Q1 (#321) — a test-invented catalogue entry is fully usable by its declaration alone', () => {
  // Reuses three EXISTING question ids (job, kinder, partner), in a novel order and a novel
  // combination no production entry declares — proving the engine is driven purely by
  // `CatalogueEntry.steps` + `QUESTIONS`, not by any hidden knowledge of "the six" or "the
  // three". If a special case for Segment 1 or Segment 2 had crept into `walk`/`countRemaining`
  // /`isReachableFor`, this entry would misbehave even though nothing about it is malformed.
  const invented: CatalogueEntry = { id: 'q1-invented-entry' as never, steps: ['kinder', 'job', 'partner'] }

  it('walks in the declared order, independent of every real entry', () => {
    expect(nextStepFor(invented, {})).toEqual({ kind: 'question', id: 'kinder' })
    expect(nextStepFor(invented, { kinder: 'Nein' })).toEqual({ kind: 'question', id: 'job' })
    // job's own gate follow-up still fires — the invented entry inherits it "for free" because
    // the gate is declared on the QUESTION, not on any entry.
    expect(nextStepFor(invented, { kinder: 'Nein', job: 'Selbstständig' })).toEqual({ kind: 'gate', id: 'gewerbe' })
    expect(nextStepFor(invented, { kinder: 'Nein', job: 'Angestellt' })).toEqual({ kind: 'question', id: 'partner' })
    expect(nextStepFor(invented, { kinder: 'Nein', job: 'Angestellt', partner: 'Ja' })).toEqual({ kind: 'done' })
  })

  it('reachability and remaining-count both honour the invented order, not the real entries’ order', () => {
    expect(isReachableFor(invented, {}, 'job')).toBe(false) // kinder comes first HERE
    expect(isReachableFor(invented, { kinder: 'Nein' }, 'job')).toBe(true)
    expect(remainingStepsFor(invented, {})).toBe(3)
    expect(remainingStepsFor(invented, { kinder: 'Nein', job: 'Selbstständig' })).toBe(0) // terminal still applies
  })

  it('buildStepIndex accepts it and attributes every one of its steps (including job’s follow-up gate) to it', () => {
    const index = buildStepIndex({ invented })
    expect(index.get('kinder')).toBe('invented')
    expect(index.get('job')).toBe('invented')
    expect(index.get('partner')).toBe('invented')
    expect(index.get('gewerbe')).toBe('invented') // job's followUp, walked transitively
  })
})

// ------------------------------------------------------------------------------------------
// #321 Q4 / D2 — "a gate is declared as a follow-up of the question that determines it, never
// as a bare position in an entry's own step list" — proven structurally, across ALL real
// entries, plus the deliberate break the prototype's own defect (`Interview.jsx:14,52`) is.
// ------------------------------------------------------------------------------------------

describe('Q4 / D2 (#321) — ADR-0031 §4 as a structural gate, not a rule someone has to remember', () => {
  /** Every declared (determining question, answer, gate) triple, derived from QUESTIONS itself. */
  function allDeterminedGates(): ReadonlyArray<readonly [EntryStepId, string, EntryStepId]> {
    const rows: Array<readonly [EntryStepId, string, EntryStepId]> = []
    for (const [questionId, decl] of Object.entries(QUESTIONS) as ReadonlyArray<[EntryStepId, QuestionDeclaration]>) {
      if (decl.followUps === undefined) continue
      for (const [answerValue, targets] of Object.entries(decl.followUps)) {
        for (const target of targets) {
          const targetId = typeof target === 'string' ? target : target.step
          if (QUESTIONS[targetId].kind === 'gate') rows.push([questionId, answerValue, targetId])
        }
      }
    }
    return rows
  }

  // The context each determining question itself needs to be reachable at all — `isReachableFor`
  // replays the WHOLE path from empty (#318's P2), so a gate nested behind an earlier branch
  // (krypto-gate behind kap-depot behind einkuenfte) needs that earlier branch answered too,
  // not just its own immediate trigger. Keyed by the GATE, not the question, since that is
  // this test's own unit of iteration.
  const GATE_PREFIXES: Readonly<Partial<Record<EntryStepId, Answers>>> = {
    gewerbe: {}, // job is the Minimal-Gate's first question — no earlier context needed
    'ch-only': { job: 'Angestellt' }, // ausland is the second question
    'krypto-gate': { partner: 'Nein', homeoffice: 'Nie', weg: '0', tage: '200', fortbildung: 'Nein', einkuenfte: 'Kapitalerträge' },
    'vermietung-gate': { partner: 'Nein', homeoffice: 'Nie', weg: '0', tage: '200', fortbildung: 'Nein', einkuenfte: 'Vermietung' },
  }

  it('every gate in the registry is unreachable before, and reachable immediately after, the answer that determines it', () => {
    const rows = allDeterminedGates()
    // Sanity: this must actually cover something, or the property below is vacuous (ADR-0021
    // — "a check that iterates the same array the implementation produces asserts nothing").
    expect(rows.length).toBeGreaterThanOrEqual(4) // gewerbe, ch-only, krypto-gate, vermietung-gate
    // Every gate the registry declares must have a prefix above — an omission here would make
    // that gate's row silently use `{}`, which is a real gap, not a pass (ADR-0021 amendment §1:
    // the existence branch, not just the validity branch).
    for (const [, , gateId] of rows) {
      expect(GATE_PREFIXES[gateId], `GATE_PREFIXES is missing an entry for "${gateId}"`).toBeDefined()
    }

    for (const [questionId, answerValue, gateId] of rows) {
      const entryId = entryForStep(gateId)
      expect(entryId, `entryForStep found no owner for "${gateId}"`).toBeDefined()
      const entry = ENTRIES[entryId!]
      const prefix = GATE_PREFIXES[gateId] ?? {}
      const before: Answers = prefix
      const after: Answers = { ...prefix, [questionId]: answerValue }
      expect(isReachableFor(entry, before, gateId)).toBe(false)
      expect(isReachableFor(entry, after, gateId)).toBe(true)
    }
  })

  it('buildStepIndex rejects a gate hung directly in an entry’s .steps — the prototype’s own defect, reproduced deliberately', () => {
    // `as never` bypasses `CatalogueEntry.steps`'s `readonly QuestionId[]` type on purpose —
    // this is exactly the shape the type system already makes unrepresentable through normal
    // authoring; this test proves the RUNTIME guard also catches the same shape reached via a
    // bypass (e.g. an `any`-typed caller), same defect class as Interview.jsx:14,52 (the
    // Ausland gate firing on question 9 of 9 instead of immediately after `ausland`).
    const malformed: CatalogueEntry = {
      id: 'malformed' as never,
      steps: ['job', 'ausland', 'kinder', 'gewerbe'] as never,
    }
    expect(() => buildStepIndex({ malformed })).toThrow(/is a gate but appears directly in entry "malformed"\.steps/)
  })

  it('the real ENTRIES table is well-formed — buildStepIndex(ENTRIES) does not throw (this is what module load already relies on)', () => {
    expect(() => buildStepIndex(ENTRIES)).not.toThrow()
  })
})

// ------------------------------------------------------------------------------------------
// #321 D3 — entries partition the question-id space.
// ------------------------------------------------------------------------------------------

describe('D3 (#321) — entries must partition the question-id space', () => {
  it('buildStepIndex throws when two entries claim the same step id', () => {
    const a: CatalogueEntry = { id: 'a' as never, steps: ['job'] }
    const b: CatalogueEntry = { id: 'b' as never, steps: ['job', 'kinder'] }
    expect(() => buildStepIndex({ a, b })).toThrow(/"job" is claimed by both entry "a" and entry "b"/)
  })

  it('does not throw when entries share no step ids', () => {
    const a: CatalogueEntry = { id: 'a' as never, steps: ['job'] }
    const b: CatalogueEntry = { id: 'b' as never, steps: ['kinder'] }
    expect(() => buildStepIndex({ a, b })).not.toThrow()
  })

  it('the real ENTRIES table partitions cleanly — minimal-gate and segment-2 share no step id', () => {
    const minimalGateIds = new Set(ENTRIES['minimal-gate'].steps)
    const segmentTwoIds = new Set(ENTRIES['segment-2'].steps)
    for (const id of minimalGateIds) expect(segmentTwoIds.has(id)).toBe(false)
  })

  it('rejects a step referenced by an entry with no QUESTIONS declaration', () => {
    const a: CatalogueEntry = { id: 'a' as never, steps: ['not-a-real-question' as never] }
    expect(() => buildStepIndex({ a })).toThrow(/has no QUESTIONS declaration/)
  })

  it('rejects a followUp target with no declaration — a typo inside a followUps value, not in an entry’s own .steps', () => {
    // The real `QUESTIONS` registry is `Record<EntryStepId, ...>` — exhaustive by construction,
    // so this exact mistake cannot exist there. Proven here against an injected registry
    // instead (buildStepIndex's optional second parameter), which is what makes the check
    // provable at all (ADR-0021) rather than merely plausible.
    const customQuestions: Readonly<Partial<Record<EntryStepId, QuestionDeclaration>>> = {
      // Reuses the real 'partner' id as the key merely because SOME real `EntryStepId` is
      // required by the type — its declaration is entirely overridden here, on purpose.
      partner: {
        id: 'partner',
        kind: 'question',
        form: { kind: 'enum', values: ['Ja'] },
        followUps: { Ja: ['typo-target' as never] },
      },
    }
    const a: CatalogueEntry = { id: 'a' as never, steps: ['partner'] }
    expect(() => buildStepIndex({ a }, customQuestions)).toThrow(/"typo-target" is referenced by entry "a" but has no QUESTIONS declaration/)
  })
})

describe('Berufsprofil — the occupation group, asked where the advice lives', () => {
  it('is its own catalogue entry, outside the Minimal-Gate', () => {
    expect(entryForStep('beruf')).toBe('berufsprofil')
    expect(nextStepFor(ENTRIES.berufsprofil, {})).toEqual({ kind: 'question', id: 'beruf' })
    expect(nextStepFor(ENTRIES.berufsprofil, { beruf: 'IT & Software' })).toEqual({ kind: 'done' })
    expect(remainingSteps({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })).toBe(0)
  })

  it('accepts only the declared occupation groups', () => {
    expect(isValidAnswer('beruf', 'Pflege & Gesundheit')).toBe(true)
    expect(isValidAnswer('beruf', 'Astronaut')).toBe(false)
  })
})

describe('AMOUNT_LATER ("Betrag später eintragen", Ticket #443 Slice 2)', () => {
  it('accepts AMOUNT_LATER only for LATER_ALLOWED_STEPS and rejects forbidden integer steps', () => {
    expect(AMOUNT_LATER).toBe('spaeter')
    for (const step of LATER_ALLOWED_STEPS) {
      expect(isValidAnswer(step, AMOUNT_LATER)).toBe(true)
    }
    for (const forbidden of [
      'weg',
      'tage',
      'ch-nichtrueckkehrtage',
      'abfindung-betrag',
      'lohnersatz-betrag',
      'nebenjob-brutto',
      'riester-einnahmen-vorjahr',
      'spenden',
    ] as const) {
      expect(isValidAnswer(forbidden, AMOUNT_LATER)).toBe(false)
    }
  })

  it('laterAmountSteps returns every declared step answered with AMOUNT_LATER', () => {
    expect(laterAmountSteps({})).toEqual([])
    expect(
      laterAmountSteps({
        spenden: 'Ja',
        'spenden-betrag': AMOUNT_LATER,
        'kv-pv': 'Nein',
        umzug: 'Ja',
        'umzug-kosten': '450',
        riester: 'Ja',
        'riester-betrag': AMOUNT_LATER,
      }),
    ).toEqual(['spenden-betrag', 'riester-betrag'])
  })

  it('laterAmountSteps ignores a stale „später“ whose parent was answered differently afterwards', () => {
    // Umzug „Ja“ → Kosten später → Umzug „Nein“: the follow-up stays stored but is no longer asked.
    expect(laterAmountSteps({ dhf: 'Nein', umzug: 'Nein', 'umzug-kosten': AMOUNT_LATER })).toEqual([])
    expect(laterAmountSteps({ dhf: 'Nein', umzug: 'Ja', 'umzug-kosten': AMOUNT_LATER })).toEqual(['umzug-kosten'])
  })

  it('amountFromAnswer parses integers and returns null for undefined or AMOUNT_LATER', () => {
    expect(amountFromAnswer(undefined)).toBeNull()
    expect(amountFromAnswer(AMOUNT_LATER)).toBeNull()
    expect(amountFromAnswer('')).toBeNull()
    expect(amountFromAnswer('0')).toBe(0)
    expect(amountFromAnswer('650')).toBe(650)
  })
})

describe('Ticket #443 Slice 5 — haushalt & gesundheit catalogue entries', () => {
  it('walks haushalt steps and finishes immediately on Nein', () => {
    expect(nextStepFor(ENTRIES.haushalt, {})).toEqual({ kind: 'question', id: 'haushalt-gate' })
    expect(nextStepFor(ENTRIES.haushalt, { 'haushalt-gate': 'Nein' })).toEqual({ kind: 'done' })
    expect(nextStepFor(ENTRIES.haushalt, { 'haushalt-gate': 'Ja' })).toEqual({
      kind: 'question',
      id: 'haushalt-dienstleistung-betrag',
    })
    expect(
      nextStepFor(ENTRIES.haushalt, {
        'haushalt-gate': 'Ja',
        'haushalt-dienstleistung-betrag': AMOUNT_LATER,
      }),
    ).toEqual({ kind: 'question', id: 'haushalt-handwerker-betrag' })
    expect(
      nextStepFor(ENTRIES.haushalt, {
        'haushalt-gate': 'Ja',
        'haushalt-dienstleistung-betrag': '1200',
        'haushalt-handwerker-betrag': '3000',
      }),
    ).toEqual({ kind: 'question', id: 'haushalt-handwerker-rechnungsbetrag' })
    expect(
      nextStepFor(ENTRIES.haushalt, {
        'haushalt-gate': 'Ja',
        'haushalt-dienstleistung-betrag': '1200',
        'haushalt-handwerker-betrag': '3000',
        'haushalt-handwerker-rechnungsbetrag': '4200',
        'haushalt-minijob-betrag': '500',
      }),
    ).toEqual({ kind: 'done' })
  })

  it('walks gesundheit steps and supports integer medical amounts', () => {
    expect(nextStepFor(ENTRIES.gesundheit, {})).toEqual({ kind: 'question', id: 'gesundheit-gate' })
    expect(nextStepFor(ENTRIES.gesundheit, { 'gesundheit-gate': 'Nein' })).toEqual({ kind: 'done' })
    expect(nextStepFor(ENTRIES.gesundheit, { 'gesundheit-gate': 'Ja' })).toEqual({
      kind: 'question',
      id: 'gesundheit-betrag',
    })
    expect(isValidAnswer('gesundheit-betrag', '2500')).toBe(true)
    expect(isValidAnswer('gesundheit-betrag', AMOUNT_LATER)).toBe(false)
    // Then what was reimbursed (ADR-0090), and the entry is done.
    expect(nextStepFor(ENTRIES.gesundheit, { 'gesundheit-gate': 'Ja', 'gesundheit-betrag': '2500' })).toEqual({ kind: 'question', id: 'gesundheit-erstattung' })
    expect(
      nextStepFor(ENTRIES.gesundheit, { 'gesundheit-gate': 'Ja', 'gesundheit-betrag': '2500', 'gesundheit-erstattung': '0' }),
    ).toEqual({ kind: 'done' })
  })
})

describe('Steuerklassen — the couple’s tax classes, in their own entry (#651)', () => {
  const couple: Answers = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet', 'partner-job': 'Angestellt', 'partner-ausland': 'Nein' }

  it('is its own entry, so the minimal gate of a married couple does not grow', () => {
    expect(entryForStep('steuerklassen')).toBe('steuerklassen')
    expect(nextStep(couple)).toEqual({ kind: 'done' })
    expect(remainingSteps(couple)).toBe(0)
  })

  it('is asked only where both spouses earn wages (§ 46 Abs. 2 Nr. 3a EStG needs both)', () => {
    expect(nextStepFor(ENTRIES.steuerklassen, couple)).toEqual({ kind: 'question', id: 'steuerklassen' })
    expect(nextStepFor(ENTRIES.steuerklassen, { ...couple, job: 'Beides' })).toEqual({ kind: 'question', id: 'steuerklassen' })
    expect(nextStepFor(ENTRIES.steuerklassen, { ...couple, 'partner-job': 'Nicht berufstätig' })).toEqual({ kind: 'done' })
    expect(nextStepFor(ENTRIES.steuerklassen, { ...couple, job: 'Rente' })).toEqual({ kind: 'done' })
    expect(nextStepFor(ENTRIES.steuerklassen, { ...couple, familienstand: 'Ledig' })).toEqual({ kind: 'done' })
    expect(nextStepFor(ENTRIES.steuerklassen, { ...couple, steuerklassen: 'IV/IV' })).toEqual({ kind: 'done' })
  })

  it('accepts the four combinations only', () => {
    for (const value of ['III/V', 'V/III', 'IV/IV', 'IV/IV mit Faktor']) expect(isValidAnswer('steuerklassen', value)).toBe(true)
    expect(isValidAnswer('steuerklassen', 'IV/IV/Faktor')).toBe(false)
    expect(isValidAnswer('steuerklassen', 'I')).toBe(false)
  })
})
