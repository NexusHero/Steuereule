import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  GERMAN_DATE_PATTERN,
  calculateWorkdays,
  commuteIncomplete,
  hasSecondWay,
  validCommutePeriods,
  employmentCoverage,
  effectivePublicHolidays,
  holidaysOnWorkdays,
  commuteCalendarByWay,
  commuterAllowanceByWay,
  type AttendanceTotals,
  type GermanState,
  type HolidayRegion,
  type IsoWeekday,
} from '@steuereule/core'
import {
  getCockpitControllerGetCockpitSummaryQueryKey,
  getCommuteControllerGetQueryKey,
  getTaxEstimateControllerGetQueryKey,
  useCommuteControllerPut,
  type CommuteInputsDto,
} from '@steuereule/api-client'
import { integerFrom } from '../../forms/integer'
import { triggerSaveErrorHaptic } from '../../forms/saveFeedback'
import { usePendingMutations } from '../../forms/usePendingMutations'
import { useTrackField } from '../../forms/useTrackField'
import { parseGermanAmount } from '../../forms/germanNumber'

export type Transport = 'pkw' | 'oepnv' | 'andere'
export const TRANSPORT: readonly Transport[] = ['pkw', 'oepnv', 'andere']

export interface WorkdaysFormInput {
  readonly saved: CommuteInputsDto | null
  /** Last year's commute, offered via „Wie {Vorjahr} übernehmen“ while this year has none. */
  readonly prior: CommuteInputsDto | null
  /** Bundesland from the master-data address, used only while no region is saved. */
  readonly addressState: GermanState | null
  readonly taxYear: number
  readonly partnerName?: string | undefined
  readonly onDone: () => void
}

/** The whole commute is one record: every save sends all of it, so its failures share one bookkeeping key. */
const COMMUTE_FIELD = 'commute'
/** Leaving one field for the next within this time saves once, not once per field. */
const BLUR_COALESCE_MS = 40

/**
 * State, validation and saving of the Arbeitstage mask. Saves run one after another, each sending the form as
 * it is when it runs; leaving a field saves a changed, consistent form; leaving the mask (the sheet's X, browser
 * back, „Zurück“) first saves what changed and waits for it (`usePendingMutations`, WEB-40); „Weiter“ waits only
 * for its own save.
 */
export function useWorkdaysForm({ saved, prior, addressState, taxYear, partnerName, onDone }: WorkdaysFormInput) {
  const queryClient = useQueryClient()
  const save = useCommuteControllerPut()

  const [workdays, setWorkdays] = useState<readonly IsoWeekday[]>((saved?.workdays as IsoWeekday[] | undefined) ?? [1, 2, 3, 4, 5])
  const [vacation, setVacation] = useState(() => saved?.vacationDaysKnown === false ? '' : daysText(saved?.vacationDays))
  const [sick, setSick] = useState(() => saved?.sickDaysKnown === false ? '' : daysText(saved?.sickDays))
  const [homeOffice, setHomeOffice] = useState(() => saved?.homeOfficeDaysKnown === false ? '' : daysText(saved?.homeOfficeDays))
  const {
    km, travelDays, setTravelDays, shortest, setShortest, secondTravelDays,
    setSecondTravelDays, secondShortest, setSecondShortest, setKm, transport, setTransport,
    workplace, setWorkplace, changed, setChanged, firstUntil, setFirstUntil,
    secondKm, setSecondKm, secondTransport, setSecondTransport, secondWorkplace, setSecondWorkplace,
    secondFrom, setSecondFrom,
  } = useCommuteRoutes(saved)
  // Further Werbungskosten of this person (ADR-0076): amount and, where the form asks, what it was.
  const {
    bodies, setBodies, bodiesNote, setBodiesNote, tools, setTools,
    toolsNote, setToolsNote, accountFees, setAccountFees, other, setOther,
    otherNote, setOtherNote,
  } = useWorkExpenses(saved)
  const { region, setRegion, regionFromAddress, setRegionFromAddress, publicHolidays, setPublicHolidays } = useHolidayRegion(saved, addressState, taxYear)
  const [otherWorkplaceAvailable, setOtherWorkplaceAvailable] = useState<boolean | null>(saved?.otherWorkplaceAvailable ?? null)
  const [claimHomeOffice, setClaimHomeOffice] = useState(saved?.claimHomeOffice ?? true)
  const [secondRegion, setSecondRegion] = useState<HolidayRegion | null>((saved?.secondPublicHolidayRegion as HolidayRegion | null) ?? null)
  const [manualHolidays, setManualHolidays] = useState(() => {
    if (saved?.publicHolidays == null) return false
    if (!saved.publicHolidayRegion && !saved.secondPublicHolidayRegion) return true
    // Older builds stored the displayed suggestion too. Only a different count indicates an override.
    return saved.publicHolidays !== effectivePublicHolidays(taxYear, { ...saved, publicHolidays: null, workdays })
  })
  const [takenOver, setTakenOver] = useState(false)

  // F4: suggest the holidays that fall on the chosen working days; the user confirms or corrects them.
  function selectRegion(fresh: HolidayRegion) {
    setRegion(fresh)
    setRegionFromAddress(false)
    setManualHolidays(false)
  }

  function toggleWorkday(tag: IsoWeekday) {
    setWorkdays((prev) => (prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag].sort((a, b) => a - b)))
  }

  /** „Wie 2025 übernehmen“ (#452 decision 8): fills the form, marked; it counts once „Weiter“ saves it. */
  function takeOverPriorYear() {
    if (!prior) return
    const days = ((prior.workdays as IsoWeekday[] | undefined) ?? [1, 2, 3, 4, 5]).slice()
    setWorkdays(days)
    setVacation(prior.vacationDaysKnown === false ? '' : daysText(prior.vacationDays))
    setSick(prior.sickDaysKnown === false ? '' : daysText(prior.sickDays))
    setHomeOffice(prior.homeOfficeDaysKnown === false ? '' : daysText(prior.homeOfficeDays))
    setOtherWorkplaceAvailable(null)
    setClaimHomeOffice(prior.claimHomeOffice ?? true)
    setKm(textFrom(prior.oneWayKm))
    setTransport(prior.transport ?? null)
    setWorkplace(prior.workplace ?? '')
    const priorRegion = (prior.publicHolidayRegion as HolidayRegion | null | undefined) ?? null
    if (priorRegion !== null) {
      setRegion(priorRegion)
      setRegionFromAddress(false)
      // The holidays fall on other days this year: recount them for the new year.
      setPublicHolidays(String(holidaysOnWorkdays(taxYear, priorRegion, days)))
    }
    setManualHolidays(false)
    setTakenOver(true)
  }

  const [firstFrom, setFirstFrom] = useState(saved?.periodFrom ?? '')
  const [lastUntil, setLastUntil] = useState(() => (saved && hasSecondWay(saved) ? saved.secondTo : saved?.periodTo) ?? '')
  function routePeriods() {
    return {
      publicHolidayRegion: region, secondPublicHolidayRegion: changed ? secondRegion : null,
      periodFrom: dateOrNull(firstFrom), periodTo: dateOrNull(changed ? firstUntil : lastUntil),
      secondFrom: changed ? dateOrNull(secondFrom) : null, secondTo: changed ? dateOrNull(lastUntil) : null,
    }
  }
  const periods = routePeriods()
  const automaticHolidays = effectivePublicHolidays(taxYear, { workdays, ...periods })
  const holidayCount = manualHolidays || (!region && !secondRegion) ? publicHolidays : String(automaticHolidays)
  const attendance = {
    vacationDaysKnown: vacation.trim() !== '',
    sickDaysKnown: sick.trim() !== '',
    homeOfficeDaysKnown: homeOffice.trim() !== '',
    claimHomeOffice,
    otherWorkplaceAvailable: taxYear >= 2023 && int(homeOffice) > 0 && claimHomeOffice ? otherWorkplaceAvailable : null,
    secondPublicHolidayRegion: changed ? secondRegion : null,
  }
  const calendarInput = {
    ...periods, ...attendance,
    year: taxYear,
    workdays,
    vacationDays: int(vacation),
    sickDays: int(sick),
    homeOfficeDays: int(homeOffice),
    publicHolidays: int(holidayCount),
  }
  const result = workdays.length > 0 ? calculateWorkdays(calendarInput) : null
  // WEB-12: a number the app cannot read is named at the field and blocks the save, never stored as 0 or dropped.
  const unreadable = {
    vacation: !wholeDaysReadable(vacation),
    sick: !wholeDaysReadable(sick),
    homeOffice: !wholeDaysReadable(homeOffice),
    publicHolidays: !wholeDaysReadable(holidayCount),
    km: !wholeDaysReadable(km),
    secondKm: changed && !wholeDaysReadable(secondKm),
    bodies: !amountReadable(bodies),
    tools: !amountReadable(tools),
    accountFees: !amountReadable(accountFees),
    other: !amountReadable(other),
  }
  const anyUnreadable = Object.values(unreadable).some(Boolean)
  const oneWayKm = integerFrom(km)
  const secondOneWayKm = changed ? integerFrom(secondKm) : null
  const firstTravel = travelDaysOf(travelDays)
  const secondTravel = changed ? travelDaysOf(secondTravelDays) : null
  function simultaneousMonths() {
    return changed && periods.periodTo && periods.secondFrom ? employmentCoverage(taxYear, [
    { from: periods.periodFrom, to: periods.periodTo }, { from: periods.secondFrom, to: periods.secondTo },
  ])?.flatMap((month, index) => month.parallel ? [{ month: index + 1, days: month.parallel }] : []) ?? [] : []
  }
  const parallelMonths = simultaneousMonths()
  function routeDatesValid() {
    return validDate(firstFrom) && validDate(lastUntil) &&
      (!changed || (periods.periodTo !== null && periods.secondFrom !== null)) &&
      validCommutePeriods(taxYear, { ...periods, travelDays: firstTravel, secondTravelDays: secondTravel })
  }
  const datesValid = routeDatesValid()
  const secondFromDate = dateOrNull(secondFrom)
  const open = commuteIncomplete({
    ...attendance, ...periods, oneWayKm, transport, travelDays: firstTravel, secondOneWayKm,
    secondFrom: changed ? secondFromDate : null, secondTravelDays: secondTravel,
    secondTransport: changed ? secondTransport : null, secondWorkplace: changed ? secondWorkplace : null,
  })
  const checkCommute = () => {
    const calendar = datesValid ? commuteCalendarByWay(taxYear, { ...calendarInput, travelDays: firstTravel, secondTravelDays: secondTravel }) : null
    const invalidDays = (datesValid && calendar === null && result?.kind === 'bestimmt') ||
      (travelDays.trim() !== '' && firstTravel === null) ||
      (changed && secondTravelDays.trim() !== '' && secondTravel === null)
    function pricedRoutes() {
      return [
        ...(oneWayKm !== null && transport !== null ? [{ oneWayKm, withCar: transport === 'pkw', from: periods.periodFrom ?? null, to: periods.periodTo, days: calendar?.[0]?.commuteDays ?? null }] : []),
        ...(secondOneWayKm !== null && secondTransport !== null ? [{ oneWayKm: secondOneWayKm, withCar: secondTransport === 'pkw', from: secondFromDate, to: periods.secondTo ?? null, days: calendar?.[1]?.commuteDays ?? null }] : []),
      ]
    }
    const ways = pricedRoutes()
    const deduction = !open && !invalidDays && result?.kind === 'bestimmt' && ways.length > 0 && datesValid ? allowanceOrNull(taxYear, workdays, result.commuteDays, ways) : null
    const invalid = result?.kind === 'widerspruch' || !datesValid || invalidDays || anyUnreadable
    return { calendar, allowance: deduction, blocked: invalid, travelInvalid: invalidDays }
  }
  const { calendar, allowance, blocked, travelInvalid } = checkCommute()

  const formData = () => ({
    ...attendance,
    workdays: [...workdays],
    vacationDays: calendarInput.vacationDays,
    sickDays: calendarInput.sickDays,
    homeOfficeDays: calendarInput.homeOfficeDays,
    oneWayKm,
    transport,
    workplace: workplace.trim() === '' ? null : workplace.trim(),
    publicHolidays: !manualHolidays || holidayCount.trim() === '' ? null : int(holidayCount),
    publicHolidayRegion: region,
    professionalBodiesEur: parseGermanAmount(bodies),
    professionalBodiesNote: note(bodiesNote),
    workEquipmentEur: parseGermanAmount(tools),
    workEquipmentNote: note(toolsNote),
    accountFeesEur: parseGermanAmount(accountFees),
    otherWorkExpensesEur: parseGermanAmount(other),
    otherWorkExpensesNote: note(otherNote),
    periodFrom: periods.periodFrom,
    periodTo: periods.periodTo,
    secondTo: periods.secondTo,
    secondOneWayKm,
    secondTransport: changed ? secondTransport : null,
    secondWorkplace: changed ? note(secondWorkplace) : null,
    secondFrom: periods.secondFrom,
    travelDays: firstTravel,
    secondTravelDays: secondTravel,
    shortestRouteConfirmed: shortest && oneWayKm !== null ? true : null,
    secondShortestRouteConfirmed: changed && secondShortest && secondOneWayKm !== null ? true : null,
  })
  // What was last loaded or saved — leaving a field saves only real changes (#443 AC 7).
  const lastSaved = useRef<string | null>(null)
  if (lastSaved.current === null) lastSaved.current = JSON.stringify(formData())
  const latestFormData = useRef(formData)
  latestFormData.current = formData
  const canPersist = useRef(false)
  canPersist.current = !blocked
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** The last save in line: the next one starts once it settled, whatever its outcome. */
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  // WEB-40: leaving the mask saves what changed first and waits for it; a failed save keeps the user here once.
  const { track, flushThen, saveError, clearSaveError } = usePendingMutations({ flushHeld: saveIfChanged })
  const trackField = useTrackField(track, clearSaveError)

  function clearBlurTimer() {
    if (blurTimer.current !== null) {
      clearTimeout(blurTimer.current)
      blurTimer.current = null
    }
  }

  function unsavedChange(): boolean {
    return lastSaved.current !== null && JSON.stringify(latestFormData.current()) !== lastSaved.current
  }

  function persist(onSaved?: () => void, onFailed?: () => void, override?: ReturnType<typeof formData>) {
    if (!canPersist.current) return
    const attempt = queue.current.then(async () => {
      const data = override ?? latestFormData.current()
      await save.mutateAsync({
        jahr: taxYear,
        data,
        ...(partnerName === undefined ? {} : { params: { person: 'B' as const } }),
      })
      lastSaved.current = JSON.stringify(data)
      const params = partnerName === undefined ? undefined : ({ person: 'B' } as const)
      void queryClient.invalidateQueries({ queryKey: getCommuteControllerGetQueryKey(taxYear, params) })
      void queryClient.invalidateQueries({ queryKey: getCockpitControllerGetCockpitSummaryQueryKey(taxYear) })
      void queryClient.invalidateQueries({ queryKey: getTaxEstimateControllerGetQueryKey(taxYear) })
    })
    queue.current = attempt.catch(() => undefined)
    trackField(COMMUTE_FIELD, attempt)
    attempt.then(
      () => onSaved?.(),
      () => {
        triggerSaveErrorHaptic()
        onFailed?.()
      },
    )
  }

  async function applyDays(sum: AttendanceTotals) {
    clearBlurTimer()
    if (!canPersist.current || (!changed && sum.second)) return false
    const before = formData()
    const merged = {
      ...before, homeOfficeDays: sum.home, vacationDays: sum.leave, sickDays: sum.sick, travelDays: sum.first,
      secondTravelDays: changed ? sum.second : null, homeOfficeDaysKnown: true, vacationDaysKnown: true, sickDaysKnown: true,
    }
    if (!validCommutePeriods(taxYear, merged) || !commuteCalendarByWay(taxYear, merged)) return false
    return new Promise<boolean>(resolve => persist(() => {
      if (JSON.stringify(before) !== JSON.stringify(latestFormData.current())) return resolve(false)
      setVacation(String(sum.leave))
      setHomeOffice(String(sum.home))
      setSick(String(sum.sick))
      setTravelDays(String(sum.first))
      if (changed) setSecondTravelDays(String(sum.second))
      resolve(true)
    }, () => resolve(false), merged))
  }

  function saveIfChanged() {
    clearBlurTimer()
    if (canPersist.current && unsavedChange()) persist()
  }

  // „Weiter“ waits only for its own save: a save started by leaving a field (the mouse-down on
  // „Weiter“ blurs the input first) must not swallow the click.
  const [moving, setMoving] = useState(false)
  function next() {
    clearBlurTimer()
    if (blocked) return
    setMoving(true)
    persist(onDone, () => setMoving(false))
  }

  /** Leaving a field (also when the sheet is closed) saves a changed, consistent form. */
  function saveOnLeave() {
    clearBlurTimer()
    blurTimer.current = setTimeout(() => {
      blurTimer.current = null
      if (canPersist.current && unsavedChange()) persist()
    }, BLUR_COALESCE_MS)
  }

  // A field left just before the mask closes still saves.
  useEffect(
    () => () => {
      if (blurTimer.current !== null) saveIfChanged()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  return {
    fields: {
      firstFrom, setFirstFrom, lastUntil, setLastUntil,
      workdays, vacation, setVacation, sick, setSick, homeOffice, setHomeOffice, km, setKm,
      travelDays, setTravelDays, shortest, setShortest, secondTravelDays, setSecondTravelDays, secondShortest, setSecondShortest,
      transport, setTransport, workplace, setWorkplace, changed, setChanged, firstUntil, setFirstUntil,
      secondKm, setSecondKm, secondTransport, setSecondTransport, secondWorkplace, setSecondWorkplace, secondFrom, setSecondFrom,
      bodies, setBodies, bodiesNote, setBodiesNote, tools, setTools, toolsNote, setToolsNote,
      accountFees, setAccountFees, other, setOther, otherNote, setOtherNote,
      region, regionFromAddress, publicHolidays: holidayCount,
      setPublicHolidays: (value: string) => { setManualHolidays(value.trim() !== ''); setPublicHolidays(value) },
      claimHomeOffice, setClaimHomeOffice, otherWorkplaceAvailable, setOtherWorkplaceAvailable, secondRegion,
      selectSecondRegion: (value: HolidayRegion) => { setManualHolidays(false); setSecondRegion(value) },
    },
    derived: { calendar, parallelMonths, open, oneWayKm, result, unreadable, anyUnreadable, datesValid, travelInvalid, firstTravel, secondTravel, allowance },
    applyDays,
    takenOver,
    moving,
    saveError,
    toggleWorkday,
    selectRegion,
    takeOverPriorYear,
    next,
    saveOnLeave,
    flushThen,
  }
}

function textFrom(value: number | null | undefined): string {
  return value === null || value === undefined || value === 0 ? '' : String(value).replace('.', ',')
}

function daysText(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}

/** Stated travel days: a whole number 0–366, or null for an empty or unreadable field. */
function travelDaysOf(text: string): number | null {
  const n = integerFrom(text)
  return n !== null && n <= 366 ? n : null
}

function allowanceOrNull(year: number, workdays: readonly IsoWeekday[], days: number, ways: Parameters<typeof commuterAllowanceByWay>[3]): number | null {
  try {
    return commuterAllowanceByWay(year, workdays, days, ways).reduce((sum, w) => sum + w.allowance, 0)
  } catch {
    return null
  }
}

/** Empty, or a date as TT.MM.JJJJ. */
function validDate(s: string): boolean {
  return s.trim() === '' || GERMAN_DATE_PATTERN.test(s.trim())
}

function dateOrNull(s: string): string | null {
  return GERMAN_DATE_PATTERN.test(s.trim()) ? s.trim() : null
}

/** Whole euros typed the German way (WEB-46): empty is readable, anything else must parse. */
function amountReadable(s: string): boolean {
  return s.trim() === '' || parseGermanAmount(s) !== null
}

function wholeDaysReadable(s: string): boolean {
  return s.trim() === '' || integerFrom(s) !== null
}

function note(s: string): string | null {
  const t = s.trim()
  return t === '' ? null : t.slice(0, 100)
}

function int(s: string): number {
  const n = Number(s)
  return Number.isInteger(n) && n >= 0 ? n : 0
}

function useCommuteRoutes(saved: WorkdaysFormInput['saved']) {
  const [km, setKmText] = useState(textFrom(saved?.oneWayKm))
  // ADR-0093: days actually travelled replace the derived commute days; the shortest-route confirmation
  // belongs to one km value and is withdrawn whenever that value changes.
  const [travelDays, setTravelDays] = useState(daysText(saved?.travelDays))
  const [shortest, setShortest] = useState(saved?.shortestRouteConfirmed === true)
  const [secondTravelDays, setSecondTravelDays] = useState(daysText(saved?.secondTravelDays))
  const [secondShortest, setSecondShortest] = useState(saved?.secondShortestRouteConfirmed === true)
  function setKm(value: string) {
    setKmText(value)
    setShortest(false)
  }
  const [transport, setTransport] = useState<Transport | null>(saved?.transport ?? null)
  const [workplace, setWorkplace] = useState(saved?.workplace ?? '')
  // A change of job during the year (ADR-0079): the first way ends, a second one starts.
  const [changed, setChanged] = useState(() => !!saved && hasSecondWay(saved))
  const [firstUntil, setFirstUntil] = useState(() => saved && hasSecondWay(saved) ? saved.periodTo ?? '' : '')
  const [secondKm, setSecondKmText] = useState(textFrom(saved?.secondOneWayKm))
  function setSecondKm(value: string) {
    setSecondKmText(value)
    setSecondShortest(false)
  }
  const [secondTransport, setSecondTransport] = useState<Transport | null>(saved?.secondTransport ?? null)
  const [secondWorkplace, setSecondWorkplace] = useState(saved?.secondWorkplace ?? '')
  const [secondFrom, setSecondFrom] = useState(saved?.secondFrom ?? '')
  return {
    km, travelDays, setTravelDays, shortest, setShortest, secondTravelDays,
    setSecondTravelDays, secondShortest, setSecondShortest, setKm, transport, setTransport,
    workplace, setWorkplace, changed, setChanged, firstUntil, setFirstUntil,
    secondKm, setSecondKm, secondTransport, setSecondTransport, secondWorkplace, setSecondWorkplace,
    secondFrom, setSecondFrom,
  }
}

function useWorkExpenses(saved: WorkdaysFormInput['saved']) {
  const [bodies, setBodies] = useState(textFrom(saved?.professionalBodiesEur))
  const [bodiesNote, setBodiesNote] = useState(saved?.professionalBodiesNote ?? '')
  const [tools, setTools] = useState(textFrom(saved?.workEquipmentEur))
  const [toolsNote, setToolsNote] = useState(saved?.workEquipmentNote ?? '')
  const [accountFees, setAccountFees] = useState(textFrom(saved?.accountFeesEur))
  const [other, setOther] = useState(textFrom(saved?.otherWorkExpensesEur))
  const [otherNote, setOtherNote] = useState(saved?.otherWorkExpensesNote ?? '')
  return {
    bodies, setBodies, bodiesNote, setBodiesNote, tools, setTools,
    toolsNote, setToolsNote, accountFees, setAccountFees, other, setOther,
    otherNote, setOtherNote,
  }
}

function useHolidayRegion(saved: WorkdaysFormInput['saved'], addressState: WorkdaysFormInput['addressState'], taxYear: number) {
  const savedRegion = (saved?.publicHolidayRegion as HolidayRegion | null | undefined) ?? null
  const [region, setRegion] = useState<HolidayRegion | null>(savedRegion ?? addressState)
  const [regionFromAddress, setRegionFromAddress] = useState(savedRegion === null && addressState !== null)
  const [publicHolidays, setPublicHolidays] = useState(() =>
    saved?.publicHolidays == null && savedRegion === null && addressState !== null
      ? String(holidaysOnWorkdays(taxYear, addressState, (saved?.workdays as IsoWeekday[] | undefined) ?? [1, 2, 3, 4, 5]))
      : daysText(saved?.publicHolidays),
  )
  return { region, setRegion, regionFromAddress, setRegionFromAddress, publicHolidays, setPublicHolidays }
}
