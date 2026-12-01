/**
 * A small, safe syntax highlighter: it only ever produces text tokens (rendered as React text, never
 * HTML), recognises comments, strings, numbers, keywords and types for the C/JS/Python/shell family,
 * and gives up on huge files rather than freezing the tab.
 */
export type TokenKind =
  | "plain"
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "type"
  | "punct"
  | "tag"
  | "attr"

export interface Token {
  kind: TokenKind
  text: string
}

export const HIGHLIGHT_MAX_CHARS = 400_000

const KEYWORDS = new Set(
  (
    "abstract and as async await break case catch class const continue def default defer del delete do elif else " +
    "enum except export extends false final finally fn for from func function go if impl import in instanceof interface " +
    "is let match mod module mut new nil none not null or package pass private protected pub public raise readonly " +
    "return select self static struct super switch this throw true try type typeof undefined unsafe use var void " +
    "when where while with yield True False None fi then esac done echo local"
  ).split(" ")
)

type Language = "c" | "python" | "shell" | "markup" | "plain"

export function languageOf(name: string): Language {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase()
  if (
    [
      "py",
      "pyw",
      "rb",
      "r",
      "pl",
      "yaml",
      "yml",
      "toml",
      "ini",
      "conf",
      "cfg",
      "properties",
      "dockerfile",
    ].includes(ext)
  )
    return "python"
  if (["sh", "bash", "zsh", "fish", "ps1", "env", "gitignore"].includes(ext))
    return "shell"
  if (["html", "htm", "xml", "svg", "vue", "svelte", "plist"].includes(ext))
    return "markup"
  if (["txt", "log", "csv", "tsv", "srt", "vtt", "nfo", "rst"].includes(ext))
    return "plain"
  return "c"
}

function push(tokens: Token[], kind: TokenKind, text: string) {
  const last = tokens[tokens.length - 1]
  if (last && last.kind === kind) last.text += text
  else tokens.push({ kind, text })
}

function markup(source: string): Token[] {
  const tokens: Token[] = []
  const re =
    /(<!--[\s\S]*?-->)|(<\/?[\w:-]+)|(\s[\w:-]+)(?==)|("[^"]*"|'[^']*')|(\/?>)/g
  let last = 0
  for (const match of source.matchAll(re)) {
    if (match.index! > last)
      push(tokens, "plain", source.slice(last, match.index))
    const kind: TokenKind = match[1]
      ? "comment"
      : match[2]
        ? "tag"
        : match[3]
          ? "attr"
          : match[4]
            ? "string"
            : "tag"
    push(tokens, kind, match[0])
    last = match.index! + match[0].length
  }
  if (last < source.length) push(tokens, "plain", source.slice(last))
  return tokens
}

export function tokenize(source: string, language: Language): Token[] {
  if (language === "plain" || source.length > HIGHLIGHT_MAX_CHARS)
    return [{ kind: "plain", text: source }]
  if (language === "markup") return markup(source)
  const hashComments = language === "python" || language === "shell"
  const tokens: Token[] = []
  const n = source.length
  let i = 0
  while (i < n) {
    const ch = source[i]!
    const next = source[i + 1]
    if (
      (ch === "/" && next === "/" && !hashComments) ||
      (ch === "#" && hashComments)
    ) {
      const end = source.indexOf("\n", i)
      const stop = end === -1 ? n : end
      push(tokens, "comment", source.slice(i, stop))
      i = stop
      continue
    }
    if (ch === "/" && next === "*" && !hashComments) {
      const end = source.indexOf("*/", i + 2)
      const stop = end === -1 ? n : end + 2
      push(tokens, "comment", source.slice(i, stop))
      i = stop
      continue
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const triple = hashComments && source.startsWith(ch.repeat(3), i)
      const quote = triple ? ch.repeat(3) : ch
      let j = i + quote.length
      while (j < n && !source.startsWith(quote, j)) {
        if (source[j] === "\\") j++
        else if (source[j] === "\n" && quote.length === 1 && ch !== "`") break
        j++
      }
      const stop = Math.min(n, j + quote.length)
      push(tokens, "string", source.slice(i, stop))
      i = stop
      continue
    }
    if (
      /[0-9]/.test(ch) ||
      (ch === "." && next !== undefined && /[0-9]/.test(next))
    ) {
      const match =
        /^(0x[0-9a-f_]+|[0-9][0-9_]*(\.[0-9_]+)?(e[+-]?[0-9]+)?|\.[0-9]+)[a-z]*/i.exec(
          source.slice(i, i + 64)
        )
      const text = match ? match[0] : ch
      push(tokens, "number", text)
      i += text.length
      continue
    }
    if (/[A-Za-z_$@]/.test(ch)) {
      let j = i + 1
      while (j < n && /[\w$]/.test(source[j]!)) j++
      const word = source.slice(i, j)
      push(
        tokens,
        KEYWORDS.has(word)
          ? "keyword"
          : /^[A-Z][a-z0-9]/.test(word)
            ? "type"
            : "plain",
        word
      )
      i = j
      continue
    }
    push(
      tokens,
      /[{}()[\];,.:=<>+\-*/%!&|^~?]/.test(ch) ? "punct" : "plain",
      ch
    )
    i++
  }
  return tokens
}
