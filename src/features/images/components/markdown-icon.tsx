/** lucide has no Markdown glyph: the "M↓" mark, drawn on the same 24px grid and stroke. */
export function SiMarkdown({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 17V7l4.5 5L12 7v10" />
      <path d="M18 7v10" />
      <path d="m15 14 3 3 3-3" />
    </svg>
  )
}
