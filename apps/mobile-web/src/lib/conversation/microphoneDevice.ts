import { browserMicrophone, canRecord, type Microphone } from './microphone'

/** The microphone this device offers a spoken conversation: the browser's here, the system's speech recognition in the app. */
export const deviceMicrophone: Microphone = browserMicrophone

/** Whether a spoken conversation can be offered on this device at all. */
export function canConverseHere(): boolean {
  return canRecord()
}
