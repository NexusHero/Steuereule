import { useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, Chip, Feld, Input, useTheme } from '@steuereule/ui'
import { formatGermanDate } from '@steuereule/core'
import { getLinkControllerGetQueryKey, useLinkControllerGet, useLinkControllerSet, useLinkControllerJoinWithCode, type LinkResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { PartnerYearConsent } from './PartnerYearConsent'
import { StepUpInline } from '../../auth/StepUpInline'
import { useConfirmAction } from '../../confirm/useConfirmAction'
import { InlineLoadFailure } from '../shared/InlineLoadFailure'
import { triggerSaveErrorHaptic } from '../shared/saveFeedback'
import { classifyApiFailure, useApiFailureMessage } from '../../net/apiFailure'
import { PartnerLinkStatus } from './PartnerLinkStatus'
import { type Tr } from '../shared/tr'
import { PersonBForm } from './PersonBForm'

function invitationNotice(code: string, validUntil: string | null, t: Tr): string {
  const to = validUntil ? t('stammdaten.kopplung.codeGueltigBis', { datum: formatGermanDate(validUntil.slice(0, 10)) }) : ''
  return t('stammdaten.kopplung.codeAnzeige', { code, bis: to })
}

export type PartnerArea = 'lstb' | 'arbeitsweg' | 'schweiz' | 'rente'

export function TaxYearLinkSection({
  taxYear,
  onRecordPartner,
}: {
  readonly taxYear: number
  readonly onRecordPartner?: (area: PartnerArea, name: string) => void
}) {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const linkQuery = useLinkControllerGet(taxYear)
  const card = (children: ReactNode) => <Card style={{ marginVertical: theme.space.s3, padding: theme.space.s4 }}>{children}</Card>

  if (linkQuery.isPending) {
    return card(<Text style={{ ...theme.type.small, color: theme.color.tinte2 }}>{t('stammdaten.kopplungStand.loading')}</Text>)
  }
  // NM-02 / WEB-36: a failed load is not „keine Veranlagungsart“ with a choice to make — nothing is offered.
  if (linkQuery.isError) {
    return card(
      <InlineLoadFailure what={t('stammdaten.kopplungStand.loadError')} error={linkQuery.error} onRetry={() => void linkQuery.refetch()} testID="kopplung-ladefehler" />,
    )
  }
  return card(<LoadedLinkSection taxYear={taxYear} current={linkQuery.data.data} {...(onRecordPartner ? { onRecordPartner } : {})} />)
}

function LoadedLinkSection({
  taxYear,
  current,
  onRecordPartner,
}: {
  readonly taxYear: number
  readonly current: LinkResponseDto
  readonly onRecordPartner?: (area: PartnerArea, name: string) => void
}) {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const failureMessage = useApiFailureMessage()
  const setLink = useLinkControllerSet()
  const join = useLinkControllerJoinWithCode()
  const [code, setCode] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)
  // Joining shows the own data to Person A: on an older session it needs the step-up first (API-12).
  const [joinStepUp, setJoinStepUp] = useState(false)
  const [kindError, setKindError] = useState<string | null>(null)
  // A new invitation code lets whoever holds it reach this year: on an older session it needs the step-up first.
  const [kindStepUp, setKindStepUp] = useState<'zusammen' | null>(null)
  const confirmSingle = useConfirmAction('singleAssessment')
  // The server stores only a hash of the code, so the code exists in the answer that minted it and nowhere else:
  // it stays on this screen until it is left (audit 2026-12-02).
  const [issued, setIssued] = useState<{ readonly code: string; readonly validUntil: string | null } | null>(null)
  const [replaceInvitation, setReplaceInvitation] = useState(false)

  const filingType = current.filingType
  const personB = current.personB ?? null
  const validUntil = current.invitationCodeValidUntil ? new Date(current.invitationCodeValidUntil) : null
  const invitationOpen = validUntil !== null && validUntil > new Date()
  const invitationExpired = validUntil !== null && !invitationOpen
  const partnerDisplayName = personB?.firstName || t('stammdaten.kopplung.deinPartner')

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getLinkControllerGetQueryKey(taxYear) })
  }

  const selectKind = (kind: 'zusammen' | 'einzel', replace = false) => {
    setKindError(null)
    setReplaceInvitation(replace)
    setLink.mutate(
      { jahr: taxYear, data: { filingType: kind, ...(replace ? { newInvitation: true } : {}) } },
      {
        onSuccess: (response) => {
          setKindStepUp(null)
          setReplaceInvitation(false)
          const minted = response.data.invitationCode
          setIssued(kind === 'zusammen' && minted ? { code: minted, validUntil: response.data.invitationCodeValidUntil ?? null } : null)
          invalidate()
        },
        onError: (error) => {
          if (kind === 'zusammen' && classifyApiFailure(error).kind === 'step-up') return setKindStepUp('zusammen')
          triggerSaveErrorHaptic()
          setKindError(failureMessage(error))
        },
      },
    )
  }

  const redeemCode = () => {
    const cleaned = code.trim().toUpperCase()
    if (cleaned === '') return
    setJoinError(null)
    join.mutate(
      { jahr: taxYear, data: { code: cleaned } },
      {
        onSuccess: () => {
          setCode('')
          setJoinStepUp(false)
          invalidate()
        },
        onError: (error) => {
          if (classifyApiFailure(error).kind === 'step-up') return setJoinStepUp(true)
          triggerSaveErrorHaptic()
          setJoinError(joinErrorText(error, failureMessage, t))
        },
      },
    )
  }

  const joinBlock = (
    <View>
      <Text style={{ ...theme.type.small, color: theme.color.tinte2, marginBottom: theme.space.s2 }}>
        {t('stammdaten.kopplung.beitretenHinweis', { jahr: taxYear })}
      </Text>
      <Feld label={t('stammdaten.kopplung.codeLabel')}>
        <Input value={code} onChange={setCode} testID="kopplung-code" accessibilityLabel={t('stammdaten.kopplung.codeLabel')} />
      </Feld>
      {joinError ? (
        <Text style={{ ...theme.type.small, color: theme.color.tinte }} accessibilityRole="alert">
          {joinError}
        </Text>
      ) : null}
      {joinStepUp ? (
        <StepUpInline testID="kopplung-beitreten-stepup" onConfirmed={redeemCode} onCancel={() => setJoinStepUp(false)} />
      ) : (
        <Button variant="ghost" onPress={redeemCode} disabled={join.isPending} testID="kopplung-beitreten">
          {t('stammdaten.kopplung.beitreten')}
        </Button>
      )}
    </View>
  )

  return (
    <>
      <Feld label={t('stammdaten.kopplung.veranlagungsart', { jahr: taxYear })}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2, marginBottom: theme.space.s3 }}>
          <Chip active={filingType === 'zusammen'} onPress={() => selectKind('zusammen')} testID="kopplung-zusammen">
            {t('stammdaten.kopplung.zusammen')}
          </Chip>
          <Chip active={filingType === 'einzel'} onPress={() => (filingType === 'zusammen' ? confirmSingle.ask(() => selectKind('einzel'), { jahr: taxYear }) : selectKind('einzel'))} testID="kopplung-einzel">
            {t('stammdaten.kopplung.einzel')}
          </Chip>
        </View>
        {kindStepUp ? <StepUpInline testID="kopplung-einladung-stepup" onConfirmed={() => selectKind('zusammen', replaceInvitation)} onCancel={() => setKindStepUp(null)} /> : null}
        {kindError ? (
          <Text style={{ ...theme.type.small, color: theme.color.tinte }} accessibilityRole="alert" testID="kopplung-art-fehler">
            {kindError}
          </Text>
        ) : null}
      </Feld>
      {confirmSingle.dialog}
      <PartnerLinkStatus taxYear={taxYear} onChanged={invalidate} />
      <PartnerYearConsent taxYear={taxYear} current={current} onChanged={invalidate} />
      {filingType === 'zusammen' && current.personBHasOwnAccount ? (
        <Text style={{ ...theme.type.small, color: theme.color.tinte2 }}>
          {t('stammdaten.kopplung.eigenesKonto', { name: [personB?.firstName, personB?.lastName].filter(Boolean).join(' ') || t('stammdaten.kopplung.personB') })}
        </Text>
      ) : filingType === 'zusammen' ? (
        <View>
          {issued ? (
            <Text style={{ ...theme.type.figure, color: theme.color.tinte, marginBottom: theme.space.s2 }} testID="kopplung-code-anzeige">
              {invitationNotice(issued.code, issued.validUntil, t)}
            </Text>
          ) : invitationOpen ? (
            <View>
              <Text style={{ ...theme.type.meta, color: theme.color.tinte2, marginBottom: theme.space.s2 }} testID="kopplung-einladung-offen">
                {t('stammdaten.kopplung.einladungOffen', { datum: formatGermanDate((current.invitationCodeValidUntil ?? '').slice(0, 10)) })}
              </Text>
              {!kindStepUp ? (
                <Button variant="ghost" onPress={() => selectKind('zusammen', true)} disabled={setLink.isPending} testID="kopplung-einladung-neu">
                  {t('stammdaten.kopplung.einladungNeu')}
                </Button>
              ) : null}
            </View>
          ) : !kindStepUp ? (
            <View>
              {invitationExpired ? (
                <Text style={{ ...theme.type.meta, color: theme.color.tinte2, marginBottom: theme.space.s2 }}>{t('stammdaten.kopplung.codeAbgelaufenNeu')}</Text>
              ) : null}
              <Button variant="ghost" onPress={() => selectKind('zusammen')} disabled={setLink.isPending} testID="kopplung-einladung-erstellen">
                {t('stammdaten.kopplungStand.einladungErstellen')}
              </Button>
            </View>
          ) : null}
          <PersonBForm
            key={JSON.stringify([taxYear, current.personBUserId])}
            taxYear={taxYear}
            personB={personB}
            onSaved={(response) => {
              queryClient.setQueryData(getLinkControllerGetQueryKey(taxYear), response)
              invalidate()
            }}
          />
          {onRecordPartner ? (
            <>
              <Text style={{ ...theme.type.small, color: theme.color.tinte2, marginTop: theme.space.s3 }}>
                {t('stammdaten.kopplung.ohneKonto')}
              </Text>
              <Button variant="ghost" onPress={() => onRecordPartner('lstb', partnerDisplayName)} testID="partner-lstb">
                {t('stammdaten.kopplung.erfassen.lstb', { name: partnerDisplayName })}
              </Button>
              <Button variant="ghost" onPress={() => onRecordPartner('schweiz', partnerDisplayName)} testID="partner-schweiz">
                {t('stammdaten.kopplung.erfassen.schweiz', { name: partnerDisplayName })}
              </Button>
              <Button variant="ghost" onPress={() => onRecordPartner('arbeitsweg', partnerDisplayName)} testID="partner-arbeitsweg">
                {t('stammdaten.kopplung.erfassen.arbeitsweg', { name: partnerDisplayName })}
              </Button>
              <Button variant="ghost" onPress={() => onRecordPartner('rente', partnerDisplayName)} testID="partner-rente">
                {t('stammdaten.kopplung.erfassen.rente', { name: partnerDisplayName })}
              </Button>
            </>
          ) : null}
          {/* The interview set this joint return up (UX review H3); a partner who already created theirs can still be joined. */}
          {joinBlock}
        </View>
      ) : (
        joinBlock
      )}
    </>
  )
}

/** The server names why a code did not work (KopplungService.joinWithCode); say it in plain words. */
function joinErrorText(error: unknown, failureMessage: (error: unknown) => string, t: Tr): string {
  const failure = classifyApiFailure(error)
  if (failure.code === 'INVITATION_CODE_EXPIRED') return t('stammdaten.kopplung.fehler.abgelaufen')
  if (failure.code === 'INVITATION_IS_OWN') return t('stammdaten.kopplung.fehler.eigenerCode')
  if (failure.kind === 'offline') return t('stammdaten.kopplung.fehler.offline')
  // NM-02: only an unknown or malformed code is „unknown“; a 409, 429 or 500 says what it is.
  if (failure.kind === 'not-found' || failure.kind === 'validation') return t('stammdaten.kopplungStand.codeUnbekannt')
  return failureMessage(error)
}
