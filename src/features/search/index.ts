/**
 * Search — public surface: the results page the files route renders for `?q=`, the highlighter,
 * and the link builder. The ⌘K provider registers itself from ./register.
 */
export { SearchResults } from "./SearchResults"
export { Highlight } from "./HighlightedText"
export { searchHref } from "./provider"
