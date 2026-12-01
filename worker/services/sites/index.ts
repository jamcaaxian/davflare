/**
 * Sites service — the public surface for routes and MCP (wave 3).
 *
 * MCP mapping: `sites_list` → listSites, `sites_config` → configureSite, `sites_delete` →
 * deleteSite, `publish_site` → publishFolderAsSiteDetailed (cleans a previous generated publish, removes
 * manifests and records the source — the same semantics as `POST /api/sites {slug, source}`).
 */
export {
  checkSiteSlug,
  configureSite,
  deleteSite,
  listSites,
  type ConfigureInput,
} from "./admin"
export {
  publishAlbum,
  publishBookshelf,
  publishDownloads,
  publishFolderAsSite,
  publishFolderAsSiteDetailed,
  publishNav,
  publishPodcast,
  prepareStaticSite,
} from "./publish"
export { handleDirPublish, handleDocsPublish } from "./publish-batched"
export {
  handleCustomSiteRequest,
  handleSitesHostRequest,
  parseSitesPath,
  parseSitesRootPath,
} from "./serve"
