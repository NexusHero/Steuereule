/** Plays one piece of audio after the other on this device. */
export interface AudioOutput {
  /** Resolves when the piece was played to its end; rejects when the device could not play it. */
  play(audio: Blob): Promise<void>
  stop(): void
}
