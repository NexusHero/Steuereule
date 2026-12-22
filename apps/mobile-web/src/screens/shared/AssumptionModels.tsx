import { formatNumberIn } from '../../i18n/localeFormat'
import { useState } from 'react'
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme } from '@steuereule/ui'
import { useYearPreviewControllerAssumptions } from '@steuereule/api-client'
import { asCents, centsFromEuro, euroFromCents, formatEuroCents, type Cents } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'

type Props = {year:number; target?:Cents|undefined}
type Band = {from:number;to:number}
const money = (value:number) => formatEuroCents(euroFromCents(asCents(value)))
const show = (lo:number,hi:number) => money(lo) + (lo===hi ? '' : ' … ' + money(hi))
const range = (b:Band) => show(centsFromEuro(b.from),centsFromEuro(b.to))

export function AssumptionModels(props:Props) {
  const {t} = useTranslation(APP_NS)
  const [open,toggle] = useState(false)
  return <>
    <Button variant="ghost" onPress={() => toggle(!open)}>{t(open ? 'paperComparison.close' : 'trial.open')}</Button>
    {open && <Variants {...props} />}
  </>
}

function Variants({year,target}: Props) {
  const {t,i18n} = useTranslation(APP_NS)
  const theme = useTheme()
  const query = useYearPreviewControllerAssumptions(year,{query:{retry:false,staleTime:0}})
  const body = {...theme.type.body,color:theme.color.tinte}
  if (query.isError) return <Button onPress={() => void query.refetch()}>{t('trial.failed')}</Button>
  if (!query.data || query.isFetching) return <Text style={body}>{t('vorschau.laden')}</Text>
  return <View style={{gap:theme.space.s2}}>
    <Text style={body}>{t('trial.scope',{year})}</Text>
    {query.data.data.steps.map(({person,rule,before,after,rate,rateSource,originalEur,alternativeEur,missing}) => {
      const differences = before && after ? [centsFromEuro(after.from)-centsFromEuro(before.from),centsFromEuro(after.to)-centsFromEuro(before.to)] : null
      return <View key={person+rule}>
        <Text style={body}>{rule!=='payment' ? person+' · ' : ''}{t(`trial.${rule}`)}</Text>
        {!!rate && <Text style={body}>{formatNumberIn(i18n.language,rate,{maximumFractionDigits:8})} EUR/CHF · {rateSource}</Text>}
        {missing && <Text style={body}>{t(`trial.${missing}`)}</Text>}
        {originalEur!==undefined && alternativeEur!==undefined && <Text style={body}>{formatEuroCents(originalEur)} → {formatEuroCents(alternativeEur)}</Text>}
        {before && after && differences && <Text style={body}>{t('trial.result',{before:range(before),after:range(after),effect:show(Math.min(...differences),Math.max(...differences))})}</Text>}
        {after && target!==undefined && <Text style={body}>{t('trial.residual',{amount:show(target-centsFromEuro(after.to),target-centsFromEuro(after.from))})}</Text>}
      </View>
    })}
  </View>
}
