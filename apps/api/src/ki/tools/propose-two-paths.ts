import { ADVISOR_LEGAL_SOURCES, draftSourceId, simulateAdvisorFieldDelta, simulatedDraftEffect, checkDraftPerson, checkDraftRules } from '@steuereule/core'
import { checkStageValue, normalizeSourceId, validateStageTarget } from '../advisor-safety.js'
import { checkPiiFree } from '../ki.adapter.js'
import { TOOL_ARG_SCHEMAS } from '../advisor-tools.js'
import { draftContextFor, toolHandler } from './tool-call-context.js'

export const proposeTwoPathsTool = toolHandler(['propose_two_paths'], async (_call, ctx) => {
  const { request, consent, turn, answer, rejectTarget } = ctx
  const args = ctx.parseArgs(TOOL_ARG_SCHEMAS.propose_two_paths)
  if (args === null) return
  const title = args.title
  const fallbackSource = normalizeSourceId(args.sourceId)
  const rawSafe = args.safePath
  const rawMax = args.maxPath

  const safeCheck = validateStageTarget(rawSafe.screen, rawSafe.field, consent)
  if (!safeCheck.ok) {
    rejectTarget(safeCheck)
    return
  }
  const maxCheck = validateStageTarget(rawMax.screen, rawMax.field, consent)
  if (!maxCheck.ok) {
    rejectTarget(maxCheck)
    return
  }
  const safePersonCheck = checkDraftPerson(request.household, rawSafe.person, safeCheck.screen, rawSafe.field, rawSafe.label)
  const maxPersonCheck = checkDraftPerson(request.household, rawMax.person, maxCheck.screen, rawMax.field, rawMax.label)
  const personRefusal = !safePersonCheck.ok ? safePersonCheck : !maxPersonCheck.ok ? maxPersonCheck : null
  if (personRefusal) {
    answer({ ok: false, error: `${personRefusal.code}: ${personRefusal.reason}` })
    return
  }
  const safeForB = rawSafe.person === 'B'
  const maxForB = rawMax.person === 'B'

  const safeField = rawSafe.field.trim()
  const maxField = rawMax.field.trim()
  const safeValue = checkStageValue(safeCheck.screen, safeField, rawSafe.newValue)
  const maxValue = checkStageValue(maxCheck.screen, maxField, rawMax.newValue)
  if (!safeValue.ok) {
    answer({ ok: false, error: safeValue.error })
    return
  }
  if (!maxValue.ok) {
    answer({ ok: false, error: maxValue.error })
    return
  }
  const safeNewValue = safeValue.value
  const maxNewValue = maxValue.value
  if (safeForB !== maxForB) {
    answer({ ok: false, error: 'PERSON_MISMATCH: Beide Alternativen müssen dieselbe Person betreffen.' })
    return
  }
  const pathRule = [
    checkDraftRules({ screen: safeCheck.screen, values: { [safeField]: safeNewValue }, tool: 'two-paths', ...draftContextFor(turn, request, safeCheck.screen, safeForB) }),
    checkDraftRules({ screen: maxCheck.screen, values: { [maxField]: maxNewValue }, tool: 'two-paths', ...draftContextFor(turn, request, maxCheck.screen, maxForB) }),
  ].find((check) => !check.ok)
  if (pathRule && !pathRule.ok) {
    answer({ ok: false, error: `${pathRule.code}: ${pathRule.reason}` })
    return
  }

  // Two paths name no record: fine while there is exactly one, a question for the user otherwise.
  const safeRecord = ctx.resolveInstance(safeCheck.screen, safeField, rawSafe.instance)
  const maxRecord = ctx.resolveInstance(maxCheck.screen, maxField, rawMax.instance)
  if (!safeRecord.ok) {
    answer({ ok: false, error: `${safeRecord.code}: ${safeRecord.reason}` })
    return
  }
  if (!maxRecord.ok) {
    answer({ ok: false, error: `${maxRecord.code}: ${maxRecord.reason}` })
    return
  }
  try {
    if (!consent) checkPiiFree({ safeNewValue, maxNewValue, title, safeLabel: rawSafe.label, maxLabel: rawMax.label })
  } catch (error) {
    answer({ ok: false, error: error instanceof Error ? error.message : 'PII boundary rejected twoPaths payload.' })
    return
  }

  // The digest is the user's: for Person B it has neither a previous value nor an approximation.
  const unknownForB = { previousValue: null, effect: { beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0 } }
  const simulated = (screen: typeof safeCheck.screen, field: string, value: string) => {
    const sim = simulateAdvisorFieldDelta(request.digest, screen, field, value)
    return { previousValue: sim.previousValue, effect: simulatedDraftEffect(sim) }
  }
  const safeSim = safeForB ? unknownForB : simulated(safeCheck.screen, safeField, safeNewValue)
  const maxSim = maxForB ? unknownForB : simulated(maxCheck.screen, maxField, maxNewValue)
  const safeEffect = await ctx.effectOf({ screen: safeCheck.screen, instance: safeRecord.id, ...(safeForB ? { person: 'B' as const } : {}), values: [[safeField, safeNewValue]] }, safeSim.effect)
  if (!safeEffect) return
  const maxEffect = await ctx.effectOf({ screen: maxCheck.screen, instance: maxRecord.id, ...(maxForB ? { person: 'B' as const } : {}), values: [[maxField, maxNewValue]] }, maxSim.effect)
  if (!maxEffect) return
  const baseActionId = ctx.makeActionId()
  const sourceId = draftSourceId(safeCheck.screen, safeField, safeNewValue, fallbackSource)
  const maxSource = draftSourceId(maxCheck.screen, maxField, maxNewValue, fallbackSource)
  turn.sources.push(sourceId)
  if (maxSource !== sourceId) turn.sources.push(maxSource)

  turn.pendingTwoPaths = {
    title,
    sourceId,
    safePath: {
      actionId: `${baseActionId}-safe`,
      alternativeGroup: baseActionId,
      status: 'pending',
      screen: safeCheck.screen,
      field: safeField,
      instance: safeRecord.id,
      ...(safeForB ? { person: 'B' as const } : {}),
      label: rawSafe.label,
      previousValue: safeSim.previousValue,
      expectedPreviousValue: safeSim.previousValue,
      newValue: safeNewValue,
      ...safeEffect,
      reason: rawSafe.reason,
      sourceId,
      paragraph: ADVISOR_LEGAL_SOURCES[sourceId].paragraph,
    },
    maxPath: {
      actionId: `${baseActionId}-max`,
      alternativeGroup: baseActionId,
      status: 'pending',
      screen: maxCheck.screen,
      field: maxField,
      instance: maxRecord.id,
      ...(maxForB ? { person: 'B' as const } : {}),
      label: rawMax.label,
      previousValue: maxSim.previousValue,
      expectedPreviousValue: maxSim.previousValue,
      newValue: maxNewValue,
      ...maxEffect,
      reason: rawMax.reason,
      evidenceHint: rawMax.evidenceHint,
      sourceId: maxSource,
      paragraph: ADVISOR_LEGAL_SOURCES[maxSource].paragraph,
    },
  }

  answer({ ok: true, twoPaths: turn.pendingTwoPaths })
})
