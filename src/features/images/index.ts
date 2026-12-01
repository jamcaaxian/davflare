/**
 * Image host — public surface. The page lives at `/images` (lazy route); nothing else in the app
 * calls into it. Contract: shared/api/images.ts, docs/API.md "image host".
 */
export { imagesQueryKey, imagesQueryOptions } from "./api"
