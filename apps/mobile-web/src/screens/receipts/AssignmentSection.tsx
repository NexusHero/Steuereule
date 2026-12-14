import type { Assignment } from './useReceiptAssignments'
import { useState } from 'react'
import { Pressable, View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, HerkunftsChip, Input, useTheme } from '@steuereule/ui'
import { type ReceiptResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { makeStyles } from './ReceiptsScreen.styles'

const YEAR_RE = /^\d{4}$/

export function AssignmentSection({
  receipt,
  busy,
  onAssign,
}: {
  readonly busy: boolean
  readonly receipt: ReceiptResponseDto
  readonly onAssign: (assignment: Assignment) => void
}) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const z = receipt.assignment

  if (z.kind === 'ungebunden') {
    return <Text style={s.zuordnungMuted}>{tr('belege.zuordnung.ungebunden')}</Text>
  }
  if (z.kind === 'zugeordnet') {
    return <Text style={s.zuordnungSettled}>{tr('belege.zuordnung.zugeordnet', { jahr: z.taxYear })}</Text>
  }
  if (z.kind === 'vorgeschlagen') {
    return (
      <Proposed
        busy={busy}
        proposalYear={z.taxYear ?? 0}
        provenance={z.provenance ?? 'zahlungsdatum'}
        onAssign={(year) => onAssign({ id: receipt.id, taxYear: year })}
      />
    )
  }
  return (
    <View style={s.konfliktBox}>
      <Text style={s.konfliktHeading}>{tr('belege.zuordnung.konflikt.heading')}</Text>
      <Text style={s.konfliktBody}>
        {tr('belege.zuordnung.konflikt.body', { zugeordnet: z.taxYear, vorschlag: z.proposalYear })}
      </Text>
      <View style={s.actionRow}>
        <Button disabled={busy} style={s.compactButton} onPress={() => onAssign({ id: receipt.id, taxYear: z.proposalYear ?? 0 })}>
          {tr('belege.zuordnung.konflikt.resolve', { jahr: z.proposalYear })}
        </Button>
        <Button disabled={busy} variant="leise" style={s.compactButton} onPress={() => onAssign({ id: receipt.id, taxYear: z.taxYear ?? 0, proposalDismissed: true })}>
          {tr('belege.zuordnung.konflikt.keep', { jahr: z.taxYear })}
        </Button>
      </View>
    </View>
  )
}

interface ProposedProps {
  readonly busy: boolean
  readonly proposalYear: number
  readonly provenance: 'zahlungsdatum' | 'belegdatum'
  readonly onAssign: (year: number) => void
}

function Proposed({ busy, proposalYear, provenance, onAssign }: ProposedProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const [override, setOverride] = useState(false)
  const [yearText, setYearText] = useState(String(proposalYear))
  const year = Number.parseInt(yearText, 10)
  const yearValid = YEAR_RE.test(yearText) && Number.isInteger(year)

  return (
    <View>
      <View style={s.vorschlagRow}>
        <Text style={s.zuordnungMuted}>{tr('belege.zuordnung.vorgeschlagen', { jahr: proposalYear })}</Text>
        <HerkunftsChip
          source={{ rule: provenance === 'zahlungsdatum' ? tr('belege.zuordnung.regelZahlungsdatum') : tr('belege.zuordnung.regelBelegdatum') }}
        />
        {/* The rare way out is a quiet link beside the proposal, so the one-tap yes keeps its own line. */}
        {!override ? (
          <Pressable accessibilityRole="button" onPress={() => setOverride(true)} hitSlop={12} style={s.inlineLink}>
            <Text style={s.inlineLinkText}>{tr('belege.zuordnung.otherYear')}</Text>
          </Pressable>
        ) : null}
      </View>
      {!override ? (
        <View style={s.actionRow}>
          <Button disabled={busy} style={s.compactButton} onPress={() => onAssign(proposalYear)}>{tr('belege.zuordnung.confirm', { jahr: proposalYear })}</Button>
        </View>
      ) : (
        <View>
          <Input
            type="numeric"
            mono
            accessibilityLabel={tr('belege.zuordnung.otherYearLabel')}
            value={yearText}
            onChange={setYearText}
          />
          {!yearValid && <Text style={s.konfliktBody}>{tr('belege.zuordnung.yearInvalid')}</Text>}
          <View style={s.actionRow}>
            <Button
              disabled={busy || !yearValid}
              onPress={() => {
                if (yearValid) onAssign(year)
              }}
            >
              {tr('belege.zuordnung.otherYearConfirm')}
            </Button>
            <Button variant="ghost" onPress={() => setOverride(false)}>
              {tr('belege.zuordnung.otherYearCancel')}
            </Button>
          </View>
        </View>
      )}
    </View>
  )
}
