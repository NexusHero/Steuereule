import * as ScreenCapture from 'expo-screen-capture'
import { currentNativePlatform } from './platform'

/** Full blur: at half strength large figures of a tax return stay legible in the snapshot. */
const SNAPSHOT_BLUR = 1

/**
 * Keeps the tax data out of the operating system's app switcher (ADR-0122 rule 5), from the start of the app on.
 * Native, because the snapshot is taken while the app leaves the screen, before JavaScript could draw a curtain.
 *
 * iOS: a blur over the window whenever the app is not active (app switcher, background, a call, Control Center),
 * so the snapshot iOS keeps shows no figures. Screenshots stay possible while the app is in front.
 * Android: FLAG_SECURE on the window. Recents show a blank card; the same flag also blocks screenshots and screen
 * recordings of the app, which Android offers no separate switch for.
 */
export async function guardAppSwitcherSnapshot(): Promise<void> {
  const platform = currentNativePlatform()
  try {
    if (platform === 'ios') await ScreenCapture.enableAppSwitcherProtectionAsync(SNAPSHOT_BLUR)
    else if (platform === 'android') await ScreenCapture.preventScreenCaptureAsync()
  } catch {
    // A system without the API: the app runs on unguarded rather than not at all.
  }
}
