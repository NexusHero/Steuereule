import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Animated, KeyboardAvoidingView, PanResponder, Platform, Pressable, Text, View, type TextStyle, type ViewInstance, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { theme as motionTokens } from '@steuereule/tokens'
import { scrim, useTheme } from '../theme/useTheme'
import { RaisedSurface, panelFill } from '../theme/ThemeProvider'
import { useBreakpoint } from '../responsive/useBreakpoint'
import { FLOW_CONTENT_MAX_WIDTH, WIDE_CONTENT_MAX_WIDTH } from '../responsive/contentWidth'
import { useReducedMotion } from '../motion/useReducedMotion'
import { UI_NS } from '../i18n/resources'

// React Native 0.88 removed StyleSheet.absoluteFillObject; spelled out so it is the same on web and native.
const ABSOLUTE_FILL: ViewStyle = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }
const DISMISS_DRAG_DISTANCE_PX = 120
const COMPACT_ENTRY_OFFSET_PX = 40
const FOCUSABLE_SELECTOR =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [role="button"]'

export function sheetKeyboardBehavior(os: string): 'padding' | undefined {
  return os === 'ios' ? 'padding' : undefined
}

export interface SheetProps {
  readonly onClose: () => void
  readonly closeLabel?: string
  readonly children: ReactNode
  readonly testID?: string
  /**
   * Panel width from tablet up: `flow` for a mask or a question (a calm reading column),
   * `overview` (default) for wide content. Phones always get the full-width bottom sheet.
   */
  readonly width?: 'flow' | 'overview'
}

export function Sheet({ onClose, closeLabel, children, testID, width = 'overview' }: SheetProps) {
  const t = useTheme()
  const bp = useBreakpoint()
  const compact = bp === 's'
  const reducedMotion = useReducedMotion()
  const { t: tr } = useTranslation(UI_NS)
  const resolvedCloseLabel = closeLabel ?? tr('sheet.schliessen')

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const panelRef = useRef<ViewInstance | null>(null)
  const translateY = useRef(new Animated.Value(compact && !reducedMotion ? COMPACT_ENTRY_OFFSET_PX : 0)).current

  useEffect(() => {
    const focusable = panelRef.current as unknown as { focus?: () => void } | null
    focusable?.focus?.()
  }, [])

  useEffect(() => {
    if (!compact || reducedMotion) {
      translateY.setValue(0)
      return
    }
    const anim = Animated.timing(translateY, {
      toValue: 0,
      duration: motionTokens.duration.schnell,
      useNativeDriver: false,
    })
    anim.start()
    return () => anim.stop()
  }, [compact, reducedMotion, translateY])

  // Web dialog contract: focus stays inside the sheet while it is open and returns to the opener afterwards.
  // Read during the first render, before the panel takes focus.
  const openerRef = useRef<HTMLElement | null>(
    Platform.OS === 'web' && typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null,
  )
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return
    const opener = openerRef.current
    return () => {
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus()
    }
  }, [])

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return
    function trapTab(event: KeyboardEvent) {
      const panel = panelRef.current as unknown as HTMLElement | null
      if (!panel || typeof panel.querySelectorAll !== 'function') return
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
      )
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (!first || !last) return
      const active = document.activeElement as HTMLElement | null
      const inside = active !== null && panel.contains(active)
      if (event.shiftKey && (!inside || active === first || active === panel)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (!inside || active === last)) {
        event.preventDefault()
        first.focus()
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Tab') {
        trapTab(event)
        return
      }
      // A composing IME or a control that already handled Escape keeps it.
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
        onCloseRef.current()
      }
    }
    // Capture phase ensures Escape still closes the Sheet when a focused react-native-web TextInput calls stopPropagation().
    window.addEventListener('keydown', handleKeyDown, true)
    // Mobile keyboards shrink the visual viewport, sometimes without a window resize.
    const viewport = window.visualViewport ?? window
    function revealInput() {
      const field = document.activeElement
      const panel = panelRef.current as unknown as HTMLElement | null
      if (field?.matches('input, textarea') && panel?.contains(field)) field.scrollIntoView?.({ block: 'center' })
    }
    viewport.addEventListener('resize', revealInput)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      viewport.removeEventListener('resize', revealInput)
    }
  }, [])

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gestureState) => Math.abs(gestureState.dy) > 2,
        onPanResponderMove: (_event, gestureState) => {
          if (gestureState.dy > 0) {
            translateY.setValue(gestureState.dy)
          }
        },
        onPanResponderRelease: (_event, gestureState) => {
          if (gestureState.dy > DISMISS_DRAG_DISTANCE_PX) {
            onCloseRef.current()
            return
          }
          if (reducedMotion) {
            translateY.setValue(0)
            return
          }
          Animated.timing(translateY, {
            toValue: 0,
            duration: motionTokens.duration.schnell,
            useNativeDriver: false,
          }).start()
        },
        onPanResponderTerminate: () => {
          translateY.setValue(0)
        },
      }),
    [reducedMotion, translateY],
  )

  const overlayStyle: ViewStyle = {
    ...ABSOLUTE_FILL,
    flex: 1,
    zIndex: 100,
    justifyContent: compact ? 'flex-end' : 'center',
    alignItems: 'center',
    paddingHorizontal: compact ? 0 : t.space.s5,
    paddingVertical: compact ? 0 : t.space.s5,
  }

  const backdropStyle: ViewStyle = {
    ...ABSOLUTE_FILL,
    ...scrim(t),
  }

  const panelShapeStyle: ViewStyle = compact
    ? {
        width: '100%',
        maxHeight: '92%',
        borderTopLeftRadius: t.radius.lg,
        borderTopRightRadius: t.radius.lg,
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0,
      }
    : {
        width: '100%',
        maxWidth: width === 'flow' ? FLOW_CONTENT_MAX_WIDTH + 2 * t.space.s4 : WIDE_CONTENT_MAX_WIDTH,
        maxHeight: '88%',
        borderRadius: t.radius.m,
      }

  const panelStyle: ViewStyle = {
    // RaisedSurface gives the content the same ground.
    backgroundColor: panelFill(t),
    borderWidth: t.space.kontur,
    borderColor: t.color.linieWeich,
    flexShrink: 1,
    overflow: 'hidden',
  }

  const grabberAreaStyle: ViewStyle = {
    width: '100%',
    alignItems: 'center',
    paddingTop: t.space.s3,
    paddingBottom: t.space.s2,
  }

  const grabberBarStyle: ViewStyle = {
    width: 44,
    height: 4,
    borderRadius: t.radius.pille,
    backgroundColor: t.color.linie,
  }

  const headerStyle: ViewStyle = {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: t.space.s4,
    paddingTop: compact ? t.space.s1 : t.space.s3,
    paddingBottom: t.space.s2,
  }

  const closeButtonStyle: ViewStyle = {
    minHeight: 36,
    paddingHorizontal: t.space.s3,
    paddingVertical: t.space.s1,
    borderRadius: t.radius.pille,
    borderWidth: t.space.kontur,
    borderColor: t.color.linie,
    backgroundColor: t.color.flaeche,
    justifyContent: 'center',
    alignItems: 'center',
  }

  const closeButtonPressedStyle: ViewStyle = {
    opacity: 0.7,
  }

  const closeLabelStyle: TextStyle = {
    fontFamily: t.font.text,
    fontWeight: t.weight.fett,
    fontSize: t.size.s,
    color: t.color.tinte,
  }

  const bodyStyle: ViewStyle = {
    flexShrink: 1,
    minHeight: 0,
    width: '100%',
  }

  return (
    <KeyboardAvoidingView testID={testID} style={overlayStyle} behavior={sheetKeyboardBehavior(Platform.OS)}>
      <Pressable testID="sheet-backdrop" accessible={false} onPress={onClose} style={backdropStyle} />
      <Animated.View
        ref={panelRef}
        role="dialog"
        aria-modal={true}
        accessibilityViewIsModal
        {...(Platform.OS === 'web' ? ({ tabIndex: -1 } as Record<string, unknown>) : {})}
        style={[panelStyle, panelShapeStyle, { transform: [{ translateY }] }]}
      >
        {compact ? (
          <View testID="sheet-grabber" {...panResponder.panHandlers} style={grabberAreaStyle}>
            <View style={grabberBarStyle} />
          </View>
        ) : null}
        <View style={headerStyle}>
          <Pressable
            testID="sheet-schliessen"
            accessibilityRole="button"
            accessibilityLabel={resolvedCloseLabel}
            onPress={onClose}
            style={({ pressed }) => [closeButtonStyle, pressed && closeButtonPressedStyle]}
          >
            <Text style={closeLabelStyle}>{resolvedCloseLabel}</Text>
          </Pressable>
        </View>
        <RaisedSurface>
          <View style={bodyStyle}>{children}</View>
        </RaisedSurface>
      </Animated.View>
    </KeyboardAvoidingView>
  )
}
