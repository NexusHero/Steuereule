import { describe, expect, it } from 'vitest'
import { isAppVersionBelow, isNativePlatform } from './native-app'

describe('isAppVersionBelow', () => {
  it('compares major, minor and patch in order', () => {
    expect(isAppVersionBelow('1.9.9', '2.0.0')).toBe(true)
    expect(isAppVersionBelow('2.0.0', '2.0.0')).toBe(false)
    expect(isAppVersionBelow('2.1', '2.0.5')).toBe(false)
    expect(isAppVersionBelow('2.0.4', '2.0.5')).toBe(true)
  })
  it('treats an unreadable app version as too old', () => {
    expect(isAppVersionBelow('', '2.0.0')).toBe(true)
    expect(isAppVersionBelow('2.x', '2.0.0')).toBe(true)
  })
  it('ignores an unreadable minimum instead of locking everybody out', () => {
    expect(isAppVersionBelow('1.0.0', 'garbage')).toBe(false)
  })
})

describe('isNativePlatform', () => {
  it('knows ios and android only', () => {
    expect(isNativePlatform('ios')).toBe(true)
    expect(isNativePlatform('android')).toBe(true)
    expect(isNativePlatform('web')).toBe(false)
    expect(isNativePlatform(undefined)).toBe(false)
  })
})
