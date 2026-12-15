import { useRef, useState } from 'react'
import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, DateInput, Feld, Input, Option, useTheme } from '@steuereule/ui'
import { useLinkControllerUpdatePersonB, type LinkPersonBDto, type LinkPersonBDtoReligion, type LinkResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { triggerSaveErrorHaptic } from '../shared/saveFeedback'
import { useApiFailureMessage } from '../../net/apiFailure'
import { germanToIso, isoToGerman } from './masterDataMapping'
import { TaxIdHint } from '../shared/TaxIdHint'
import { todayIso } from '../shared/today'
import { ReligionPicker } from './ReligionPicker'

type PersonB = NonNullable<LinkResponseDto['personB']>

/**
 * Person B's details, started from what is stored (NM-01). „Partner-Angaben übernehmen“ sends only what the
 * user changed (WEB-29): the server keeps an absent field, so a Steuer-ID or confession the user never touched
 * is never sent as null and wiped.
 */
export function PersonBForm({ taxYear, personB, onSaved }: { readonly taxYear: number; readonly personB: PersonB | null; readonly onSaved: (response: { data: LinkResponseDto }) => void }) {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const failureMessage = useApiFailureMessage()
  const updatePersonB = useLinkControllerUpdatePersonB()
  const stored = {
    firstName: personB?.firstName ?? '',
    lastName: personB?.lastName ?? '',
    steuerId: personB?.steuerId ?? '',
    geburtsdatum: isoToGerman(personB?.geburtsdatum ?? null),
    beruf: personB?.beruf ?? '',
    religion: personB?.religion ?? null,
  }
  // Only locally edited fields override refreshed partner data. A response acknowledges
  // the submitted revision, never input entered while that request was in flight.
  const revision = useRef(0)
  const [draft, setDraft] = useState<Partial<Omit<typeof stored, 'religion'> & { religion: string | null }>>({})
  const { firstName: firstNameB, lastName: lastNameB, steuerId: taxIdB, geburtsdatum: birthDateB,
    beruf: occupationB, religion: religionB } = { ...stored, ...draft }
  function edit(patch: typeof draft) {
    revision.current++
    setMessage(null)
    setDraft(previous => ({ ...previous, ...patch }))
  }
  const [religionConsentB, setReligionConsentB] = useState(false)
  const [religionConsentMissing, setReligionConsentMissing] = useState(false)
  const [message, setMessage] = useState<{ readonly kind: 'ok' | 'fehler'; readonly text: string } | null>(null)

  const changedText = (typed: string, before: string): string | null | undefined => {
    const value = typed.trim()
    if (value === before.trim()) return undefined
    return value === '' ? null : value
  }

  const savePersonB = () => {
    setMessage(null)
    const religionChanged = religionB !== stored.religion
    if (religionChanged && religionB !== null && !religionConsentB) {
      setReligionConsentMissing(true)
      return
    }
    setReligionConsentMissing(false)
    const data: LinkPersonBDto = {}
    const firstName = changedText(firstNameB, stored.firstName)
    const lastName = changedText(lastNameB, stored.lastName)
    const steuerId = changedText(taxIdB, stored.steuerId)
    const beruf = changedText(occupationB, stored.beruf)
    const birth = changedText(birthDateB, stored.geburtsdatum)
    if (firstName !== undefined) data.firstName = firstName
    if (lastName !== undefined) data.lastName = lastName
    if (steuerId !== undefined) data.steuerId = steuerId
    if (beruf !== undefined) data.beruf = beruf
    if (birth !== undefined) data.geburtsdatum = birth === null ? null : germanToIso(birth)
    if (religionChanged) {
      data.religion = religionB as LinkPersonBDtoReligion
      if (religionB !== null) data.religionConsent = true
    }
    if (Object.keys(data).length === 0) {
      setMessage({ kind: 'ok', text: t('stammdaten.kopplungStand.personBUnveraendert') })
      return
    }
    const submitted = revision.current
    updatePersonB.mutate(
      { jahr: taxYear, data },
      {
        onSuccess: (response) => {
          onSaved(response)
          if (revision.current !== submitted) {
            setMessage({ kind: 'fehler', text: t('stammdaten.newerDraft') })
            return
          }
          setDraft({})
          setReligionConsentB(false)
          setMessage({ kind: 'ok', text: t('stammdaten.kopplungStand.personBGespeichert') })
        },
        onError: (error) => {
          triggerSaveErrorHaptic()
          setMessage({ kind: 'fehler', text: `${t('apiFehler.saveHeading')} ${failureMessage(error)} ${t('apiFehler.saveKept')}` })
        },
      },
    )
  }

  return (
    <>
      <Feld label={t('stammdaten.personB.vorname')}>
        <Input value={firstNameB} onChange={(firstName) => edit({ firstName })} autoComplete="off" accessibilityLabel={t('stammdaten.personB.vorname')} testID="personb-vorname" />
      </Feld>
      <Feld label={t('stammdaten.personB.nachname')}>
        <Input value={lastNameB} onChange={(lastName) => edit({ lastName })} autoComplete="off" accessibilityLabel={t('stammdaten.personB.nachname')} testID="personb-nachname" />
      </Feld>
      <Feld label={t('stammdaten.personB.steuerId')}>
        <Input type="numeric" value={taxIdB} onChange={(steuerId) => edit({ steuerId })} accessibilityLabel={t('stammdaten.personB.steuerId')} testID="personb-steuerid" />
        <TaxIdHint value={taxIdB} testID="personb-steuerid-hinweis" />
      </Feld>
      <Feld label={t('stammdaten.personB.geburtsdatum')}>
        <DateInput
          showFormatHint={false}
          value={birthDateB}
          onChange={(geburtsdatum) => edit({ geburtsdatum })}
          calendarLabel={t('datum.kalender')}
          max={todayIso()}
          accessibilityLabel={t('stammdaten.personB.geburtsdatum')}
          testID="personb-geburtsdatum"
        />
      </Feld>
      <Feld label={t('stammdaten.personB.beruf')}>
        <Input value={occupationB} onChange={(beruf) => edit({ beruf })} accessibilityLabel={t('stammdaten.personB.beruf')} testID="personb-beruf" />
      </Feld>
      <Feld label={t('stammdaten.religionPartner')}>
        <ReligionPicker value={religionB} onPick={(religion) => edit({ religion })} testIDPrefix="personb" />
      </Feld>
      {religionB !== null && religionB !== stored.religion ? (
        <Option selected={religionConsentB} onPress={() => setReligionConsentB(!religionConsentB)} testID="personb-einwilligung">
          {t('stammdaten.einwilligungPartner')}
        </Option>
      ) : null}
      {religionConsentMissing ? (
        <Text style={{ ...theme.type.small, color: theme.color.warn }} accessibilityLiveRegion="polite" testID="personb-einwilligung-fehlt">
          {t('stammdaten.einwilligungFehlt')}
        </Text>
      ) : null}
      {message ? (
        <Text
          style={{ ...theme.type.small, color: message.kind === 'ok' ? theme.color.tinte2 : theme.color.tinte }}
          {...(message.kind === 'fehler' ? { accessibilityRole: 'alert' as const } : { accessibilityLiveRegion: 'polite' as const })}
          testID="personb-meldung"
        >
          {message.text}
        </Text>
      ) : null}
      <Button variant="ghost" onPress={savePersonB} disabled={updatePersonB.isPending} testID="personb-speichern">
        {t('stammdaten.personB.uebernehmen')}
      </Button>
    </>
  )
}
