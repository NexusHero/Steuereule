import { useYearNotices } from './useYearNotices'
import { useState } from 'react'
import { RefreshControl, ScrollView, View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, taskSurface, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { COCKPIT_LAYOUT, makeStyles } from './CockpitScreen.styles'
import { CockpitTask } from './CockpitTask'
import { Appbar, ProgressLine, YearNotices } from './CockpitHeader'
import { EuleBannerNotice } from './CockpitNotices'
import { CockpitWorkArea, SecondaryActions } from './CockpitWorkArea'
import { MasterDataBadge } from './MasterDataBadge'
import { CockpitNoticeStack } from './CockpitNoticeStack'
import type { CockpitEmptyProps } from './cockpitTypes'

export function CockpitEmpty(props: CockpitEmptyProps) {
  const { year, onYearChange, refresh, isRefreshing, next, tileFacts, onOpenInterview, onOpenAssessment, onOpenCapital, onOpenRental, onOpenKinder, onOpenOfficialForm, progress, bp } = props
  const { deadlineAnswers, deadlineFacts, assessed, filed, wageTaxAllowance } = useYearNotices(year, props.isSignedIn, props.answers)
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const choice = bp === 's' ? { width: '100%' as const } : { flexGrow: 1, flexBasis: 200 }
  const [topics, setTopics] = useState(false)
  const guided = props.isSignedIn && props.onOpenOwl && !next && tileFacts === null && !filed && !props.filedViaElster
  return (
    <ScrollView
      contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen}
      refreshControl={<RefreshControl refreshing={refresh.pulling} onRefresh={refresh.onPull} />}
      testID="screen-container"
    >
      <Appbar year={year} onYearChange={onYearChange} isRefreshing={isRefreshing} />
      <YearNotices filed={filed} showFiledMarker assessed={assessed === true} year={year} answers={deadlineAnswers} facts={deadlineFacts} />
      <EuleBannerNotice />
      <View style={styles.emptyBlock}>
        {!filed ? <>
        <Text style={styles.heading}>{tr(guided ? 'enrol.begin' : 'cockpit.empty.heading')}</Text>
        {props.masterData ? <MasterDataBadge masterData={props.masterData} /> : null}
        <ProgressLine progress={progress} />
        {guided && props.onOpenOwl ? (
          <View style={{ width: '100%', maxWidth: COCKPIT_LAYOUT.startMaxWidth, gap: t.space.s3, marginTop: t.space.s4, padding: t.space.s4, borderRadius: t.radius.lg, backgroundColor: taskSurface(t) }}>
            <Button onPress={props.onOpenOwl} testID="cockpit-start-owl">{tr('enrol.owl')}</Button>
            <View style={{ flexDirection: bp === 's' ? 'column' : 'row', flexWrap: 'wrap', gap: t.space.s3 }}>
              {props.onOpenReceipts ? (
                <View style={choice}>
                  <Button style={{ width: '100%' }} variant="ghost" onPress={props.onOpenReceipts} testID="cockpit-start-receipts">{tr('enrol.receipts')}</Button>
                </View>
              ) : null}
              <View style={choice}>
                <Button style={{ width: '100%' }} variant="ghost" onPress={onOpenInterview} testID="cockpit-interview">{tr('enrol.manual')}</Button>
              </View>
            </View>
          </View>
        ) : next ? (
          <CockpitTask next={next} />
        ) : tileFacts === null ? (
          <Button onPress={onOpenInterview} style={styles.cta} testID="cockpit-interview">
            {tr('cockpit.answerQuestions')}
          </Button>
        ) : null}
        {props.filedViaElster ? (
        <Text style={styles.elsterHint} testID="cockpit-elster-hinweis">
          {tr('cockpit.elsterHinweis')}
        </Text>
      ) : null}
        </> : null}
        <CockpitNoticeStack wageTaxAllowance={wageTaxAllowance} {...props} />
        <CockpitWorkArea {...props} alreadyFiled={filed} />
        {guided ? (
          <View style={{ width: '100%', maxWidth: COCKPIT_LAYOUT.startMaxWidth, paddingHorizontal: t.space.s4 }}>
            <Button variant="ghost" style={styles.cta} onPress={() => setTopics(!topics)} testID="cockpit-topics">
              {tr(topics ? 'enrol.less' : 'enrol.topics')}
            </Button>
          </View>
        ) : null}
        {!guided || topics ? <SecondaryActions
          tileFacts={tileFacts}
          onOpenAssessment={onOpenAssessment}
          onOpenOfficialForm={onOpenOfficialForm}
          onOpenCapital={onOpenCapital}
          onOpenRental={onOpenRental}
          onOpenKinder={onOpenKinder}
          kinderTestID="cockpit-empty-kinder"
        /> : null}
      </View>
    </ScrollView>
  )
}
