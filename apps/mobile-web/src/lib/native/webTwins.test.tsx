// In a browser the device seams answer "nothing here": no store, no pickers, no push, no biometrics.
import { describe, expect, it } from 'vitest'
import { storeBilling } from './storeBilling'
import { receiptSources } from './receiptSources'
import { onDeviceTokenChange, onNotificationOpened, pushDeviceSystem } from './pushSystem'

describe('the web twins of the device seams', () => {
  it('sells nothing through a store', async () => {
    expect(storeBilling.platform).toBeNull()
    expect(await storeBilling.productPrice('p')).toBeNull()
    expect(await storeBilling.purchase('p', 't')).toEqual({ status: 'cancelled' })
    await expect(storeBilling.finish({ transaction: '', accountToken: null, productId: 'p' })).resolves.toBeUndefined()
    expect(await storeBilling.unfinished()).toEqual([])
  })

  it('has no pickers to open', async () => {
    expect(await receiptSources.camera()).toEqual({ status: 'cancelled' })
    expect(await receiptSources.library(false)).toEqual({ status: 'cancelled' })
    expect(await receiptSources.document(['application/pdf'], false)).toEqual({ status: 'cancelled' })
  })

  it('has no push: denied, no token, and nothing to listen to', async () => {
    expect(pushDeviceSystem.platform).toBeNull()
    expect(await pushDeviceSystem.getPermission()).toBe('denied')
    expect(await pushDeviceSystem.requestPermission()).toBe('denied')
    expect(await pushDeviceSystem.getDeviceToken()).toBeNull()
    expect(onDeviceTokenChange(() => undefined)()).toBeUndefined()
    expect(onNotificationOpened(() => undefined)()).toBeUndefined()
  })
})
