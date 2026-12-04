import { describe, expect, it } from 'vitest'
import { storeUrlFor } from './storeUrls'

describe('the store link of the update screen', () => {
  it('leads Android to the Play listing of the package', () => {
    expect(storeUrlFor('android')).toBe('https://play.google.com/store/apps/details?id=de.steuereule.app')
  })
  it('uses the configured App Store address on iOS', () => {
    expect(storeUrlFor('ios', { iosStoreUrl: 'https://apps.apple.com/de/app/id1234567890' })).toBe('https://apps.apple.com/de/app/id1234567890')
  })
  it('falls back to the App Store itself while the app has no Apple id yet', () => {
    expect(storeUrlFor('ios', {})).toBe('https://apps.apple.com/')
    expect(storeUrlFor('ios', { iosStoreUrl: '' })).toBe('https://apps.apple.com/')
  })
})
