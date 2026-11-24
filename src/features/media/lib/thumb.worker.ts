import type { PixelSize } from "./image-size"
import { renderThumbs, type RenderedThumbs } from "./render"

export interface RenderRequest {
  id: number
  blob: Blob
  size: PixelSize | null
}

export type RenderResponse =
  | { id: number; ok: true; result: RenderedThumbs }
  | { id: number; ok: false; error: string; undecodable: boolean }

// The app tsconfig has DOM types only; describe the worker scope we use.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<RenderRequest>) => void) | null
  postMessage(message: RenderResponse): void
}

scope.onmessage = async (event) => {
  const { id, blob, size } = event.data
  try {
    scope.postMessage({ id, ok: true, result: await renderThumbs(blob, size) })
  } catch (error) {
    const name = (error as Error)?.name
    scope.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      undecodable: name === "InvalidStateError" || name === "EncodingError",
    })
  }
}
