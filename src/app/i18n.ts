import { embedMessages } from "@/embed/i18n"
import { authMessages } from "@/features/auth/i18n"
import { filesMessages } from "@/features/files/i18n"
import { imagesMessages } from "@/features/images/i18n"
import { mediaMessages } from "@/features/media/i18n"
import { pasteMessages } from "@/features/paste/i18n"
import { playgroundMessages } from "@/features/playground/i18n"
import { requestsMessages } from "@/features/requests/i18n"
import { searchMessages } from "@/features/search/i18n"
import { settingsMessages } from "@/features/settings/i18n"
import { sharesMessages } from "@/features/shares/i18n"
import { sitesMessages } from "@/features/sites/i18n"
import { transfersMessages } from "@/features/transfers/i18n"
import { trashMessages } from "@/features/trash/i18n"
import { commonMessages } from "@/lib/i18n/common"
import { registerCatalog } from "@/lib/i18n/core"

import { shellMessages } from "./shell/i18n"

/**
 * Every namespace the app knows. Features edit their own `i18n.ts`; this file only lists them.
 * Keys are `"<namespace>.<key>"`, checked at compile time via the augmentation below.
 */
export const catalog = {
  common: commonMessages,
  shell: shellMessages,
  auth: authMessages,
  files: filesMessages,
  media: mediaMessages,
  transfers: transfersMessages,
  shares: sharesMessages,
  requests: requestsMessages,
  images: imagesMessages,
  paste: pasteMessages,
  trash: trashMessages,
  sites: sitesMessages,
  settings: settingsMessages,
  playground: playgroundMessages,
  search: searchMessages,
  embed: embedMessages,
} as const

declare module "../lib/i18n/core" {
  interface I18nRegister {
    catalog: typeof catalog
  }
}

registerCatalog(catalog)
