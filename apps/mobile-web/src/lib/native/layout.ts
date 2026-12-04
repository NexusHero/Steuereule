import type { ViewStyle } from 'react-native'

/** React Native 0.88 removed `StyleSheet.absoluteFillObject`; spelled out, the same on web and native. */
export const ABSOLUTE_FILL: ViewStyle = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }
