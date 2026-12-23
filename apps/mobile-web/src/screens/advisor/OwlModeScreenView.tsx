import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import type { OwlCardsDisplay } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { runningTaxYear } from '../../config/taxYear'
import { OwlTopBar } from './OwlTopBar'
import { OWL_PANEL_WIDTHS, writeOwlPanelWidth, writeOwlSidebarOpen } from '../../lib/owlSidebarPreference'
import { ResizeHandle } from './chat/ResizeHandle'
import { useOptionalSwitchToTab } from '../../routing/ShellState'
import { makeStyles } from './OwlModeScreen.styles'
import { useOwlModeScreen } from './useOwlModeScreen'
import { owlPanelWidths } from './OwlModeHelpers'
import { OwlModeChat } from './OwlModeChat'
import { OwlModeWorkbench } from './OwlModeWorkbench'
import { OwlModeProjectPanel } from './OwlModeProjectPanel'
import { OwlModeSheets } from './OwlModeSheets'
import type { OwlModeScreenProps } from './OwlModeScreen.types'

export function OwlModeScreenView({
  onDone = () => {},
  onBack,
  taxYear = runningTaxYear(),
  initialCards = [],
  initialMessages,
  onDismissCard,
  onAcceptPath,
  optInEnabled = true,
  onToggleOptIn,
  profession,
  onChooseProfession,
  onSendMessage,
  drafts,
  onClearConversation,
  conversations,
  activeConversationId,
  onSelectConversation,
  projects,
  onSelectConversationInYear,
  onNewConversation,
  onRenameConversation,
  model,
  onDeleteConversation,
  onSearchConversations,
  showHomeOffice = true,
  context,
  onSummarize,
  connection,
  onRecheckConnection,
  notes,
  onAddNote,
  onEditNote,
  onDeleteNote,
  situation,
  onSaveSituation,
  opening,
}: OwlModeScreenProps & { readonly initialCards: readonly OwlCardsDisplay[] }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const switchToTab = useOptionalSwitchToTab()
  const owl = useOwlModeScreen({
    onDone,
    taxYear,
    initialCards,
    initialMessages,
    onDismissCard,
    onSendMessage,
    drafts,
    onClearConversation,
    onSearchConversations,
    situation,
    onSaveSituation,
    notes,
    onAddNote,
    onEditNote,
    onDeleteNote,
  })
  const {
    bp,
    bridge,
    wide,
    panelOpen,
    setPanelChoice,
    closePanel,
    setPrivacyOpen,
    setSettingsOpen,
    conversationsOpen,
    setConversationsOpen,
    setConnectionOpen,
    setSessionSummaryOpen,
    sidebarOpen,
    setSidebarOpen,
    sidebarWidth,
    setSidebarWidth,
    workbenchWidth,
    setWorkbenchWidth,
    windowWidth,
    cards,
    pendingDrafts,
  } = owl

  const workbench = <OwlModeWorkbench owl={owl} taxYear={taxYear} onDone={onDone} onAcceptPath={onAcceptPath} styles={styles} />

  /** The project of the tax year: its conversations and its notes. Sidebar on desktop, sheet elsewhere. */
  const projectPanel = (afterSwitch: () => void) => (
    <OwlModeProjectPanel
      owl={owl}
      taxYear={taxYear}
      afterSwitch={afterSwitch}
      styles={styles}
      conversations={conversations}
      activeConversationId={activeConversationId}
      projects={projects}
      onSelectConversation={onSelectConversation}
      onSelectConversationInYear={onSelectConversationInYear}
      onNewConversation={onNewConversation}
      onRenameConversation={onRenameConversation}
      onDeleteConversation={onDeleteConversation}
      onSearchConversations={onSearchConversations}
    />
  )

  // One layout for every width (#476): the chat is the screen. The workbench is a side panel on a
  // wide screen and a sheet over the chat everywhere else, and only there when it is needed.
  // What the panels may take: the chat keeps its minimum, whatever was dragged or remembered.
  const showSidebar = Boolean(wide && sidebarOpen && conversations && onSelectConversation)
  const showWorkbench = panelOpen && wide
  // The panels share the room the page really has: beside the app's navigation, which keeps one width on every
  // tab (design audit #682), that is less than the window. Until the first layout the window stands in.
  const [bodyWidth, setBodyWidth] = useState<number | null>(null)
  const { sidebarMax, sidebarShown, workbenchMax, workbenchShown } = owlPanelWidths({ windowWidth: bodyWidth ?? windowWidth, sidebarWidth, workbenchWidth, showSidebar, showWorkbench })

  return (
    <View style={styles.root} testID="eulen-modus-screen">
      <OwlTopBar
        onBack={onBack}
        hintCount={cards.length}
        draftCount={pendingDrafts.length}
        panelOpen={panelOpen}
        onTogglePanel={() => (panelOpen ? closePanel() : setPanelChoice('open'))}
        onOpenPrivacy={() => setPrivacyOpen(true)}
        onOpenSettings={onToggleOptIn || onChooseProfession || onClearConversation ? () => setSettingsOpen(true) : undefined}
        onOpenConversations={
          conversations && onSelectConversation
            ? () => {
                if (!wide) return setConversationsOpen(true)
                writeOwlSidebarOpen(!sidebarOpen)
                setSidebarOpen(!sidebarOpen)
              }
            : undefined
        }
        conversationsExpanded={wide ? sidebarOpen : conversationsOpen}
        connection={connection && bridge?.reconnecting ? { kind: 'restoring' } : connection}
        onOpenConnection={connection ? () => setConnectionOpen(true) : undefined}
        onOpenSessionSummary={() => setSessionSummaryOpen(true)}
        compact={bp === 's' || (bodyWidth ?? windowWidth) < 900}
      />

      <View style={styles.body} onLayout={(e) => setBodyWidth(e.nativeEvent.layout.width)}>
        {showSidebar ? (
          <>
            <ScrollView style={[styles.projectSidebar, { flexBasis: sidebarShown }]} contentContainerStyle={styles.projectSidebarContent} testID="eule-project-sidebar">
              {projectPanel(() => {})}
            </ScrollView>
            <ResizeHandle
              width={sidebarShown}
              min={OWL_PANEL_WIDTHS.sidebar.min}
              max={sidebarMax}
              panel="left"
              onResize={setSidebarWidth}
              onCommit={(next) => writeOwlPanelWidth('sidebar', next)}
              label={tr('eule.workspace.resizeSidebar')}
              testID="eule-resize-sidebar"
            />
          </>
        ) : null}

        <View style={styles.chatMain} testID="eule-chat-main">
          <OwlModeChat
            owl={owl}
            compact={bp === 's'}
            switchToTab={switchToTab}
            styles={styles}
            model={model}
            drafts={drafts}
            opening={opening}
            situation={situation}
            onSaveSituation={onSaveSituation}
            showHomeOffice={showHomeOffice}
            context={context}
            onSummarize={onSummarize}
          />
        </View>

        {showWorkbench ? (
          <>
            <ResizeHandle
              width={workbenchShown}
              min={OWL_PANEL_WIDTHS.workbench.min}
              max={workbenchMax}
              panel="right"
              onResize={setWorkbenchWidth}
              onCommit={(next) => writeOwlPanelWidth('workbench', next)}
              label={tr('eule.workspace.resizeWorkbench')}
              testID="eule-resize-workbench"
            />
            <ScrollView style={[styles.sidePanel, { flexBasis: workbenchShown }]} contentContainerStyle={styles.sidePanelContent} testID="eule-workbench-panel">
              {workbench}
            </ScrollView>
          </>
        ) : null}
      </View>

      <OwlModeSheets
        owl={owl}
        taxYear={taxYear}
        optInEnabled={optInEnabled}
        workbench={workbench}
        projectPanel={projectPanel}
        styles={styles}
        connection={connection}
        onRecheckConnection={onRecheckConnection}
        onSearchConversations={onSearchConversations}
        activeConversationId={activeConversationId}
        onSelectConversation={onSelectConversation}
        situation={situation}
        onSaveSituation={onSaveSituation}
        notes={notes}
        onAddNote={onAddNote}
        onEditNote={onEditNote}
        onDeleteNote={onDeleteNote}
        profession={profession}
        onChooseProfession={onChooseProfession}
        onToggleOptIn={onToggleOptIn}
        onClearConversation={onClearConversation}
      />
    </View>
  )
}
