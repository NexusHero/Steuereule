import { File, Paths } from 'expo-file-system'
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio'
import { createNativeAudioOutput, type PlayerDevice } from './nativeAudioOutput'
import type { AudioOutput } from './audioOutput.types'

function makePlayer(): PlayerDevice {
  // The voice plays through the speaker and in silent mode, as a call would; the microphone may stay open beside it.
  void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true }).catch(() => undefined)
  const player = createAudioPlayer(null)
  return {
    replace: (uri) => player.replace({ uri }),
    play: () => player.play(),
    pause: () => player.pause(),
    onStatus: (listener) => {
      const subscription = player.addListener('playbackStatusUpdate', (status) => listener({ finished: status.didJustFinish }))
      return () => subscription.remove()
    },
  }
}

let counter = 0
const files = {
  keep: async (audio: Blob) => {
    const file = new File(Paths.cache, `eule-stimme-${Date.now()}-${counter++}.wav`)
    file.create()
    file.write(new Uint8Array(await new Response(audio).arrayBuffer()))
    return { uri: file.uri, remove: () => (file.exists ? file.delete() : undefined) }
  },
}

export function deviceAudioOutput(): AudioOutput | null {
  return createNativeAudioOutput(makePlayer, files)
}
