import { describe, expect, it } from 'vitest'
import { currentNativePlatform, isNativeApp, nativePlatformOf } from './platform'

describe('native platform detection', () => {
  it('names ios and android and nothing else', () => {
    expect(nativePlatformOf('ios')).toBe('ios')
    expect(nativePlatformOf('android')).toBe('android')
    expect(nativePlatformOf('web')).toBeNull()
    expect(nativePlatformOf('windows')).toBeNull()
  })

  it('is no native app in the browser the tests run in', () => {
    expect(currentNativePlatform()).toBeNull()
    expect(isNativeApp()).toBe(false)
  })
})
