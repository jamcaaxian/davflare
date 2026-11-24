/** Starts playback; autoplay may be refused (no user gesture yet) and older engines return nothing. */
export function play(media: HTMLMediaElement): void {
  try {
    const result = media.play() as Promise<void> | undefined
    result?.catch(() => undefined)
  } catch {
    // Not supported here: the native controls remain.
  }
}

/** Play/pause; returns true once handled. */
export function togglePlayback(media: HTMLMediaElement | null): boolean {
  if (!media) return false
  if (media.paused) play(media)
  else media.pause()
  return true
}
