/**
 * Slice: media/thumbs. Implements `GET /api/photos` (media across the drive merged with the photo
 * index) and `POST /api/photos/meta` (ETag-conditional merge into the per-folder index).
 * Contract: shared/api/photos.ts. Index helpers: worker/services/photos/index-file.ts.
 */
import { placeholderRouter } from "./placeholder"

export const photosRoutes = placeholderRouter("/api/photos")
