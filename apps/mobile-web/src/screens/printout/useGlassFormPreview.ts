// The reads behind the structured preview and the sections they make, in the order of the official forms.
import { useTranslation } from 'react-i18next'
import type { Answers, Screen } from '@steuereule/core'
import {
  useCapitalControllerGet,
  useChSalaryCertificateControllerGet,
  useChildrenControllerList,
  useCommuteControllerGet,
  useConfirmationControllerGet,
  useInterviewControllerGetInterview,
  useLinkControllerGet,
  useLstbControllerGetLstb,
  useMasterDataControllerRead,
  usePrintoutControllerLiveValues,
  usePensionControllerGet,
  useRentalControllerGet,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useExpertMode } from '../../lib/expertModePreference'
import { useAcroFieldSaver } from './useAcroFieldSaver'
import { formatProvenanceBadge, provenanceIndex } from './glassFormProvenance'
import { est1aSection, haushaltSection, vorsorgeSection } from './glassFormHouseholdRows'
import { anlageNSection, nGreSection } from './glassFormEmploymentRows'
import { kapSection, kindSection, rentalSection, renteSection } from './glassFormAssetRows'
import { countRows, visibleSectionsFor } from './glassFormFilter'
import type { GlassFormSection, GlassLiveValues, GlassRowContext } from './glassFormTypes'

export function useGlassFormPreview(year: number, activeFilter: string) {
  const { t: tr } = useTranslation(APP_NS)

  const masterDataQuery = useMasterDataControllerRead()
  const linkQuery = useLinkControllerGet(year)
  const interviewQuery = useInterviewControllerGetInterview(year)
  const lstbQuery = useLstbControllerGetLstb(year)
  const commuteQuery = useCommuteControllerGet(year)
  const chQuery = useChSalaryCertificateControllerGet(year)
  const pensionQuery = usePensionControllerGet(year)
  const capitalQuery = useCapitalControllerGet(year)
  const rentalQuery = useRentalControllerGet(year)
  const childrenQuery = useChildrenControllerList(year)
  const confirmationQuery = useConfirmationControllerGet(year)

  const expertMode = useExpertMode()
  const saveAcroField = useAcroFieldSaver({
    year,
    masterData: masterDataQuery.data?.data ?? null,
  })
  // What the printout would print, per copy (A/B, each child, each rental object), straight from the API.
  // Both views read it: the official form shows it in place, the structured rows name the same values.
  const liveValuesQuery = usePrintoutControllerLiveValues(year)
  const liveForms = liveValuesQuery.data?.data.forms ?? []
  // Without printed values (a year without Vordrucke, Person B's own account) the rows fall back to the masks' figures.
  const live: GlassLiveValues = { forms: liveForms, hasLive: liveForms.length > 0, settled: !liveValuesQuery.isPending }

  const linkData = linkQuery.data?.data ?? null
  const isJoint = linkData?.filingType === 'zusammen'
  const partnerName = linkData?.personB?.firstName?.trim() || 'Partner (Person B)'

  const lstbBQuery = useLstbControllerGetLstb(year, { person: 'B' }, { query: { enabled: isJoint } })
  const commuteBQuery = useCommuteControllerGet(year, { person: 'B' }, { query: { enabled: isJoint } })
  const chBQuery = useChSalaryCertificateControllerGet(year, { person: 'B' }, { query: { enabled: isJoint } })
  const pensionBQuery = usePensionControllerGet(year, { person: 'B' }, { query: { enabled: isJoint } })
  const interviewBQuery = useInterviewControllerGetInterview(
    year,
    { eintrag: 'lebenslagen', person: 'B' },
    { query: { enabled: isJoint } },
  )

  const provenanceByKey = provenanceIndex(confirmationQuery.data?.data ?? null)
  const prov = (screen: Screen, field?: string): string => {
    const found = field ? provenanceByKey.get(`${screen}.${field}`) : undefined
    return formatProvenanceBadge(found, tr)
  }
  const ctx: GlassRowContext = { year, isJoint, partnerName, tr: (key, options) => tr(key, options ?? {}), prov }

  const md = readValue(masterDataQuery)
  const answers = (interviewQuery.data?.data.answers ?? {}) as Answers
  const answersB = (interviewBQuery.data?.data.answers ?? {}) as Answers
  const lstb = readValue(lstbQuery)
  const lstbB = readValue(lstbBQuery)
  const commute = readValue(commuteQuery)
  const commuteB = readValue(commuteBQuery)
  const ch = readValue(chQuery)
  const chB = readValue(chBQuery)
  const kinderData = readValue(childrenQuery)
  const cap = readValue(capitalQuery)
  const rental = readValue(rentalQuery)
  const pension = readValue(pensionQuery)
  const pensionB = readValue(pensionBQuery)

  // C-32: a failed read leaves its rows empty; the preview says so and offers one retry of the failed reads.
  const reads = [masterDataQuery, linkQuery, interviewQuery, lstbQuery, commuteQuery, chQuery, pensionQuery, capitalQuery, rentalQuery, childrenQuery, confirmationQuery, liveValuesQuery, lstbBQuery, commuteBQuery, chBQuery, pensionBQuery, interviewBQuery]
  const failedReads = reads.filter((q) => q.isError)
  const loadFailure =
    failedReads.length === 0
      ? null
      : {
          error: failedReads[0]?.error,
          retry: () => {
            for (const q of failedReads) void q.refetch()
          },
        }

  const sources = confirmationQuery.data?.data.annexes.flatMap((annex) => annex.values) ?? []
  const sections: GlassFormSection[] = [
    est1aSection(md, linkData, answers, answersB, ctx),
    anlageNSection({ lstb, lstbB, commute, commuteB, answers }, live, ctx),
    nGreSection(ch, chB, live, ctx),
    vorsorgeSection(lstb, lstbB, answers, live, ctx),
    kindSection(kinderData, ctx),
    kapSection(cap, ctx),
    rentalSection(rental, ctx),
    renteSection(pension, pensionB, ctx),
    haushaltSection(answers, ctx),
  ].filter((section): section is GlassFormSection => section !== null).map((section) => ({
    ...section,
    rows: section.rows.map((row) => {
      if (!row.field) return row
      const matches = sources.filter((item) => item.screen === row.screen && item.field === row.field && (item.person ?? 'A') === (row.person === 'B' ? 'B' : 'A'))
      // A repeated record or an aggregate must never point to a different person's or property's file.
      const source = matches.length === 1 && matches[0]?.instance == null ? matches[0]?.provenance : undefined
      if (!source) return row
      return { ...row, provenanceLabel: formatProvenanceBadge(source, tr), ...(source.receiptId ? { receiptId: source.receiptId } : {}) }
    }),
  }))

  return {
    loadFailure,
    fieldOrigin: (screen: Screen, field: string, person: 'A' | 'B', instance: string | null) => {
      const match = confirmationQuery.data?.data.annexes.flatMap(annex => annex.values).find(item =>
        item.screen === screen && item.field === field && (item.person ?? 'A') === person && (item.instance ?? null) === instance)
      return formatProvenanceBadge(match?.provenance, tr)
    },
    liveForms,
    expertMode,
    saveAcroField,
    partnerName,
    sections,
    conflictingHousehold: isJoint && md?.familienstand === 'ledig',
    loading: reads.some((query) => query.isLoading),
    totalRows: countRows(sections),
    visibleSections: visibleSectionsFor(sections, activeFilter),
  }
}

function readValue<T>(query: { readonly data?: { readonly data: T } | undefined }): T | null {
  return query.data?.data ?? null
}
