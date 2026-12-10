import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { Text } from 'react-native'
import { Input } from './Input'
import { Field } from './Field'
import { Chip } from './Chip'
import { renderUi } from '../test-utils'

describe('Input', () => {
  it('reports typed text via onChange', () => {
    const onChange = vi.fn()
    renderUi(<Input value="" onChange={onChange} placeholder="du@beispiel.de" />)
    fireEvent.change(screen.getByPlaceholderText('du@beispiel.de'), { target: { value: 'a@b.de' } })
    expect(onChange).toHaveBeenCalledWith('a@b.de')
  })

  it('masks a password field', () => {
    renderUi(<Input type="password" value="secret" onChange={() => {}} testID="pw" />)
    // RN-Web renders secureTextEntry as type=password
    expect(screen.getByTestId('pw').getAttribute('type')).toBe('password')
  })

  it('gives a numeric field the numeric keyboard mode', () => {
    renderUi(<Input type="numeric" value="" onChange={() => {}} testID="num" />)
    expect(screen.getByTestId('num').getAttribute('inputmode')).toBe('numeric')
  })

  it('passes an autofill hint to the DOM (#451 slice 2)', () => {
    renderUi(<Input value="" onChange={() => {}} testID="plz" autoComplete="postal-code" />)
    expect(screen.getByTestId('plz').getAttribute('autocomplete')).toBe('postal-code')
  })

  it('switches autofill off on numeric (amount) fields by default', () => {
    renderUi(<Input type="numeric" value="" onChange={() => {}} testID="betrag" />)
    expect(screen.getByTestId('betrag').getAttribute('autocomplete')).toBe('off')
  })

  it('lets a numeric field ask for a one-time code instead', () => {
    renderUi(<Input type="numeric" value="" onChange={() => {}} testID="otp" autoComplete="one-time-code" />)
    expect(screen.getByTestId('otp').getAttribute('autocomplete')).toBe('one-time-code')
  })

  it('does not set numeric inputmode on plain text inputs', () => {
    renderUi(<Input type="text" value="" onChange={() => {}} testID="txt" />)
    expect(screen.getByTestId('txt').getAttribute('inputmode')).not.toBe('numeric')
  })

  it('renders mono/tabular-nums for tax-number fields', () => {
    renderUi(<Input value="12 345" onChange={() => {}} testID="mono" mono />)
    const el = screen.getByTestId('mono') as HTMLElement
    expect(el.style.fontFamily).toContain('Geist Mono')
  })

  it('replaces the browser focus outline with a Funke halo and forwards onFocus / onBlur', () => {
    const onFocus = vi.fn()
    const onBlur = vi.fn()
    renderUi(<Input value="" onChange={() => {}} testID="input-focus" onFocus={onFocus} onBlur={onBlur} />)
    const el = screen.getByTestId('input-focus') as HTMLElement
    expect(el.style.outlineStyle).toBe('none')

    fireEvent.focus(el)
    expect(onFocus).toHaveBeenCalledOnce()
    // The browser's own ring gives way to the design system's Funke halo (#682).
    expect(el.style.outlineStyle).toBe('solid')
    expect(el.style.outlineWidth).toBe('3px')

    fireEvent.blur(el)
    expect(onBlur).toHaveBeenCalledOnce()
  })
})

describe('Feld', () => {
  it('renders the label and the child control', () => {
    renderUi(
      <Field label="E-Mail">
        <Text>control</Text>
      </Field>,
    )
    expect(screen.getByText('E-Mail')).toBeTruthy()
    expect(screen.getByText('control')).toBeTruthy()
  })

  it('shows the error line when present, hides it otherwise', () => {
    const { rerender } = renderUi(
      <Field label="Passwort" error="Mindestens 6 Zeichen.">
        <Text>x</Text>
      </Field>,
    )
    expect(screen.getByText('Mindestens 6 Zeichen.')).toBeTruthy()
    rerender(
      <Field label="Passwort">
        <Text>x</Text>
      </Field>,
    )
    expect(screen.queryByText('Mindestens 6 Zeichen.')).toBeNull()
  })
})

describe('Chip', () => {
  it('fires onPress', () => {
    const onPress = vi.fn()
    renderUi(<Chip onPress={onPress}>Erstmal als Gast umschauen</Chip>)
    fireEvent.click(screen.getByText('Erstmal als Gast umschauen'))
    expect(onPress).toHaveBeenCalledOnce()
  })

  it('renders in the active (lime-filled) state', () => {
    // Active fills the chip with lime; assert it still renders + stays pressable.
    const onPress = vi.fn()
    renderUi(
      <Chip active onPress={onPress}>
        an
      </Chip>,
    )
    fireEvent.click(screen.getByText('an'))
    expect(onPress).toHaveBeenCalledOnce()
  })

  // A chosen chip was told apart only by its colour and a ✓ hidden from assistive technology: react-native-web
  // writes no attribute for `accessibilityState`, so a screen reader heard every year chip the same (WCAG 4.1.2).
  it('says whether it is chosen, as aria-pressed like Option', () => {
    renderUi(
      <>
        <Chip active testID="an">an</Chip>
        <Chip testID="aus">aus</Chip>
      </>,
    )
    expect((screen.getByTestId('an') as HTMLElement).getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByTestId('aus') as HTMLElement).getAttribute('aria-pressed')).toBe('false')
  })

  it('renders the pro (nacht) variant', () => {
    renderUi(<Chip variant="pro">pro</Chip>)
    expect(screen.getByText('pro')).toBeTruthy()
  })

  it('applies_the_caller_supplied_style_alongside_its_own', () => {
    // Regression: `style` was accepted but silently dropped (oxlint no-unused-vars, ADR-0019
    // finding) — the DS spec (components/actions/Chip.d.ts) declares it as part of the contract.
    renderUi(
      <Chip testID="tag" style={{ marginTop: 12 }}>
        tag
      </Chip>,
    )
    expect((screen.getByTestId('tag') as HTMLElement).style.marginTop).toBe('12px')
  })

  it('keeps_its_touch_target_and_press_dimming_over_the_caller_style', () => {
    renderUi(
      <Chip testID="tag" style={{ marginTop: 12, minHeight: 10, opacity: 1 }}>
        tag
      </Chip>,
    )
    const el = screen.getByTestId('tag') as HTMLElement
    expect(el.style.marginTop).toBe('12px')
    expect(el.style.minHeight).toBe('44px')
    fireEvent.keyDown(el, { key: ' ' })
    expect(getComputedStyle(el).opacity).toBe('0.7')
  })
})
