import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, type UiTheme } from '@steuereule/ui'
import { useMasterDataControllerRead, type KapitalFeldDto, type KapitalResponseDto } from '@steuereule/api-client'
import {
  capitalWithholdingSuggestion,
  centsFromEuro,
  euroFromCents,
  churchMembership,
  churchTaxRate,
  formatEuro,
  formatEuroCents,
  germanStateOfPostalCode,
  type CapitalFieldId,
  type ChurchMembership,
  type ChurchTaxRange,
} from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'

type Owner = KapitalResponseDto['inhaber']

function recorded(state: KapitalResponseDto['kapitalertraege']): number | null {
  return state.kind === 'erfasst' && state.value !== undefined ? state.value : null
}

/**
 * The amounts that follow from what is already on the mask (ADR-0101 §22): the Soli and the church tax from the
 * Kapitalertragsteuer, and a Freistellungsauftrag that covered the whole income. Offered on a click, never written
 * on their own: the certificate's own figures win where the user has it.
 */
export function WithholdingSuggestions({
  response,
  taxYear,
  joint,
  send,
}: {
  readonly response: KapitalResponseDto
  readonly taxYear: number
  readonly joint: boolean
  readonly send: (field: CapitalFieldId, data: KapitalFeldDto) => void
}) {
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(useTheme())
  const masterData = useMasterDataControllerRead().data?.data
  if (response.depot.kind !== 'deutscher-broker') return null

  const church = ownChurch(response.inhaber, masterData?.religion ?? null, masterData?.plz ?? null)
  const income = recorded(response.kapitalertraege)
  const withheld = recorded(response.kapitalertragsteuer)
  const suggestion = capitalWithholdingSuggestion({
    year: taxYear,
    incomeCent: income === null ? null : centsFromEuro(income),
    withheldTaxCent: withheld === null ? null : centsFromEuro(withheld),
    membership: church.membership,
    churchRate: church.rate,
    jointAssessment: joint,
  })
  const required = new Set(response.requiredFields)
  const open = (field: CapitalFieldId) => required.has(field) && recorded(response[field]) === null
  const record = (field: CapitalFieldId, value: number) => send(field, { kind: 'erfasst', value })

  const offerExemption = income !== null && suggestion.allowanceCoversIncome && (open('kapitalertragsteuer') || open('sparerPauschbetrag'))
  const soli = open('solidaritaetszuschlag') && suggestion.solidaritySurchargeCent !== null ? euroFromCents(suggestion.solidaritySurchargeCent) : null
  const churchTax = open('kirchensteuer') && suggestion.churchTaxCent !== null ? euroFromCents(suggestion.churchTaxCent) : null
  if (!offerExemption && soli === null && churchTax === null) return null

  return (
    <View style={s.box} testID="kapital-vorschlaege">
      {offerExemption ? (
        <View>
          <Text style={s.hint}>{tr('kapital.vorschlag.freistellungHinweis', { ertraege: formatEuro(income), pauschbetrag: formatEuro(euroFromCents(suggestion.allowanceCent)) })}</Text>
          <Button
            variant="leise"
            onPress={() => {
              record('sparerPauschbetrag', income)
              for (const field of ['kapitalertragsteuer', 'solidaritaetszuschlag', 'kirchensteuer'] as const) if (open(field)) record(field, 0)
            }}
            testID="kapital-freistellung-reicht"
          >
            {tr('kapital.vorschlag.freistellung')}
          </Button>
        </View>
      ) : null}
      {soli !== null ? (
        <Button variant="leise" onPress={() => record('solidaritaetszuschlag', soli)} testID="kapital-soli-berechnet">
          {tr('kapital.vorschlag.soli', { betrag: formatEuroCents(soli) })}
        </Button>
      ) : null}
      {churchTax !== null ? (
        <Button variant="leise" onPress={() => record('kirchensteuer', churchTax)} testID="kapital-kirchensteuer-berechnet">
          {church.membership.kind === 'none'
            ? tr('kapital.vorschlag.keineKirchensteuer')
            : tr('kapital.vorschlag.kirchensteuer', { betrag: formatEuroCents(churchTax), satz: String(Math.round((church.rate?.from ?? 0) * 100)) })}
        </Button>
      ) : null}
    </View>
  )
}

/** The church of whoever holds the depot: the user's own master data; a partner's or a joint depot stays open. */
function ownChurch(owner: Owner, religion: string | null, postalCode: string | null): { readonly membership: ChurchMembership; readonly rate: ChurchTaxRange | null } {
  if (owner === 'B' || owner === 'gemeinsam') return { membership: { kind: 'unknown' }, rate: null }
  const membership = churchMembership(religion)
  if (membership.kind !== 'member') return { membership, rate: null }
  return { membership, rate: churchTaxRate(germanStateOfPostalCode(postalCode), membership.church, postalCode) }
}

function makeStyles(t: UiTheme) {
  const box: ViewStyle = { gap: t.space.s2, marginBottom: t.space.s3 }
  const hint: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  return { box, hint }
}
