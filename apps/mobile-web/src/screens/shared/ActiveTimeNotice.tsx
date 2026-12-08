import { useState } from 'react'
import { Text, View, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, useTheme } from '@steuereule/ui'
import { getActiveTimeControllerStateQueryKey, useActiveTimeControllerSetTracking, useActiveTimeControllerState } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'

/**
 * The notice about the counted time (ADR-0126 §6), shared by the Verlauf's „Pro Stunde“ and the Datenschutz page, shown until the user has answered it: what is counted, what is
 * stored, and the two answers. Nothing is counted before the answer, so nobody is measured without having read it.
 */
export function ActiveTimeNotice() {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const title: TextStyle = { ...t.type.emphasis, color: t.color.tinte, marginBottom: t.space.s2 }
  const body: TextStyle = { ...t.type.small, color: t.color.tinte2, marginBottom: t.space.s4 }
  const hint: TextStyle = { ...t.type.caption, color: t.color.tinte2, marginBottom: t.space.s2 }
  const queryClient = useQueryClient()
  // The Verlauf it stands in is only shown to an account; without an answer from the server it shows nothing.
  const state = useActiveTimeControllerState()
  const answer = useActiveTimeControllerSetTracking()
  const [error, setError] = useState<unknown>(null)
  const failureMessage = useApiFailureMessage()
  if (state.data?.data.informed !== false) return null

  async function decide(tracking: boolean) {
    setError(null)
    try {
      await answer.mutateAsync({ data: { tracking } })
    } catch (e) {
      setError(e)
    }
    await queryClient.invalidateQueries({ queryKey: getActiveTimeControllerStateQueryKey() })
  }

  return (
    <Card testID="aktive-zeit-hinweis">
      <Text style={title} accessibilityRole="header">
        {tr('aktiveZeit.hinweis.titel')}
      </Text>
      <Text style={body}>{tr('aktiveZeit.hinweis.text')}</Text>
      {error !== null ? (
        <Text style={hint} accessibilityRole="alert">
          {failureMessage(error, { server: tr('aktiveZeit.fehler'), unknown: tr('aktiveZeit.fehler') })}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }}>
        <Button onPress={() => void decide(true)} disabled={answer.isPending} testID="aktive-zeit-hinweis-zaehlen">
          {tr('aktiveZeit.hinweis.zaehlen')}
        </Button>
        <Button variant="ghost" onPress={() => void decide(false)} disabled={answer.isPending} testID="aktive-zeit-hinweis-nicht">
          {tr('aktiveZeit.hinweis.nicht')}
        </Button>
      </View>
    </Card>
  )
}
