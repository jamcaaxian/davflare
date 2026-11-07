Server-rendered HTML for public surfaces: the share landing page and extract-code form
(`/share/{token}`), the file-request upload page (`/collect/{token}`), and generated site pages
(album, bookshelf, podcast, downloads, docs, directory listing, nav). Owned by the shares/collect
and sites slices. Escape every dynamic value with `escapeHtml` / `safeJsonForScript`
(worker/core/security.ts) and send a CSP on every page.
