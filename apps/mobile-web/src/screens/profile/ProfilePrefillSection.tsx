import { useState } from 'react'
import { ActivityIndicator, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Input, useTheme, type UiTheme } from '@steuereule/ui'
import { prefillYears, todayIso, toGermanDate } from '@steuereule/core'
import {
  getPrefillControllerGetStateQueryKey,
  invalidateTaxYear,
  usePrefillControllerEnd,
  usePrefillControllerEnterCode,
  usePrefillControllerGetState,
  usePrefillControllerRequest,
  type EnterPrefillCodeResponseDto,
} from '@steuereule/api-client'
import { useQueryClient } from '@tanstack/react-query'
import { APP_NS } from '../../i18n/resources'
import { useAccountSession } from '../../auth/useAccountSession'
import { classifyApiFailure, useApiFailureMessage } from '../../net/apiFailure'
import { useConfirmAction } from '../../confirm/useConfirmAction'
import { PrefillNoticeSwitch } from './PrefillNoticeSwitch'

const date = (iso: string | null | undefined) => (iso ? (toGermanDate(iso.slice(0, 10)) ?? iso) : '')

/**
 * ADR-0121: the Belegabruf in the profile. Invisible while the server has no source (`verfuegbar: false`). The
 * request and the code are only the person's own, with a confirmed address; what a retrieval fills waits,
 * unconfirmed, on „Prüfen & bestätigen“, and a report never replaces a value already there.
 */
export function ProfilePrefillSection() {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const { state: session } = useAccountSession()
  const verified = session.status === 'signed-in' && session.session.user.emailVerified === true
  const query = usePrefillControllerGetState()
  const request = usePrefillControllerRequest()
  const enterCode = usePrefillControllerEnterCode()
  const end = usePrefillControllerEnd()
  const failureMessage = useApiFailureMessage()
  const confirmEnd = useConfirmAction('prefillEnd')
  const [code, setCode] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<EnterPrefillCodeResponseDto['abruf'] | null>(null)
  const [revocation, setRevocation] = useState<'widerrufen' | 'nicht-unterstuetzt' | null>(null)

  if (query.isPending) {
    return (
      <Card style={styles.card} testID="profil-belegabruf">
        <ActivityIndicator size="small" color={t.color.tinte} accessibilityLabel={tr('profil.belegabruf.laden')} />
      </Card>
    )
  }

  if (query.isError) {
    return (
      <Card style={styles.card} testID="profil-belegabruf">
        <Text style={styles.title}>{tr('profil.belegabruf.titel')}</Text>
        <Text style={styles.error} accessibilityRole="alert" testID="profil-belegabruf-ladefehler">
          {tr('profil.belegabruf.ladefehler')}
        </Text>
        <Button variant="ghost" onPress={() => void query.refetch()} testID="profil-belegabruf-erneut">
          {tr('profil.belegabruf.erneut')}
        </Button>
      </Card>
    )
  }

  const state = query.data.data
  if (!state.verfuegbar) return null

  const busy = request.isPending || enterCode.isPending || end.isPending
  const refresh = () => queryClient.invalidateQueries({ queryKey: getPrefillControllerGetStateQueryKey() })
  const failed = (failure: unknown) => {
    const { code: reason } = classifyApiFailure(failure)
    if (reason === 'TAX_ID_MISSING') setError(tr('profil.belegabruf.steuerIdFehlt'))
    else if (reason === 'PREFILL_CODE_REFUSED') setError(tr('profil.belegabruf.codeAbgelehnt'))
    else setError(failureMessage(failure, { server: tr('profil.belegabruf.fehler'), unknown: tr('profil.belegabruf.fehler') }))
  }

  const requestCode = () => {
    setError(null)
    request.mutate(undefined, { onSuccess: () => void refresh(), onError: failed })
  }

  const submitCode = () => {
    setError(null)
    enterCode.mutate(
      { data: { code } },
      {
        onSuccess: (response) => {
          setResult(response.data.abruf)
          setCode('')
          setShowCode(false)
          void refresh()
          // The retrieval wrote into the masks of every open year: their reads are stale now.
          for (const year of prefillYears(todayIso(), [])) void invalidateTaxYear(queryClient, year)
        },
        onError: failed,
      },
    )
  }

  const endRetrieval = () =>
    confirmEnd.ask(() => {
      setError(null)
      end.mutate(undefined, {
        onSuccess: (response) => {
          setResult(null)
          setRevocation(response.data.widerruf)
          void refresh()
        },
        onError: failed,
      })
    })

  const codeForm = (
    <View style={styles.codeForm}>
      <Input
        value={code}
        onChange={setCode}
        placeholder={tr('profil.belegabruf.codePlatzhalter')}
        autoCapitalize="characters"
        autoComplete="off"
        mono
        accessibilityLabel={tr('profil.belegabruf.codeLabel')}
        testID="profil-belegabruf-code"
        onSubmit={submitCode}
      />
      <Button disabled={busy || !verified || code.trim() === ''} onPress={submitCode} testID="profil-belegabruf-code-senden">
        {tr('profil.belegabruf.codeSenden')}
      </Button>
    </View>
  )

  return (
    <Card style={styles.card} testID="profil-belegabruf">
      <Text style={styles.title}>{tr('profil.belegabruf.titel')}</Text>
      <Text style={styles.description}>{tr('profil.belegabruf.beschreibung')}</Text>
      {verified ? null : (
        <Text style={styles.description} testID="profil-belegabruf-unbestaetigt">
          {tr('profil.belegabruf.unbestaetigt')}
        </Text>
      )}

      {state.status === 'keiner' ? (
        <>
          <Button disabled={busy || !verified} onPress={requestCode} testID="profil-belegabruf-anfordern">
            {tr('profil.belegabruf.anfordern')}
          </Button>
          {showCode ? (
            codeForm
          ) : (
            <Button variant="ghost" disabled={!verified} onPress={() => setShowCode(true)} testID="profil-belegabruf-code-vorhanden">
              {tr('profil.belegabruf.codeVorhanden')}
            </Button>
          )}
        </>
      ) : null}

      {state.status === 'beantragt' ? (
        <>
          <Text style={styles.description} testID="profil-belegabruf-unterwegs">
            {tr('profil.belegabruf.unterwegs', { datum: date(state.briefErwartetAm) })}
          </Text>
          {codeForm}
        </>
      ) : null}

      {state.status === 'aktiv' ? (
        <>
          <Text style={styles.description} testID="profil-belegabruf-aktiv">
            {state.letzterAbrufAm ? tr('profil.belegabruf.aktivSeit', { datum: date(state.letzterAbrufAm) }) : tr('profil.belegabruf.aktiv')}
          </Text>
          <Button variant="leise" disabled={busy} onPress={endRetrieval} testID="profil-belegabruf-beenden">
            {tr('profil.belegabruf.beenden')}
          </Button>
        </>
      ) : null}

      <PrefillNoticeSwitch verified={verified} />

      {result === null ? null : (
        <Text style={styles.description} accessibilityRole="alert" testID="profil-belegabruf-ergebnis">
          {result.geaenderteMeldungen === 0 ? tr('profil.belegabruf.nichtsNeues') : tr('profil.belegabruf.ergebnis', { gefuellt: result.gefuellt, vorgeschlagen: result.vorgeschlagen })}
        </Text>
      )}
      {revocation === null ? null : (
        <Text style={styles.description} accessibilityRole="alert" testID="profil-belegabruf-beendet">
          {revocation === 'widerrufen' ? tr('profil.belegabruf.beendetWiderrufen') : tr('profil.belegabruf.beendetMeinElster')}
        </Text>
      )}
      {error === null ? null : (
        <Text style={styles.error} accessibilityRole="alert" testID="profil-belegabruf-fehler">
          {error}
        </Text>
      )}
      {confirmEnd.dialog}
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  return {
    card: { marginTop: t.space.s4, padding: t.space.s4, gap: t.space.s3 } as ViewStyle,
    codeForm: { gap: t.space.s2 } as ViewStyle,
    title: { ...t.type.cardTitle, color: t.color.tinte } as TextStyle,
    description: { ...t.type.small, color: t.color.tinte2 } as TextStyle,
    error: { ...t.type.small, color: t.color.fehler } as TextStyle,
  }
}
