/**
 * Play and Pause of the round buttons in page heads and on Home's tiles. A triangle centred by its box looks
 * pushed to the left, and one centred by its weight looks pushed to the right; this one sits between the two
 * (its box 1.25 of 24 right of the middle), and lucide's Play does too. So neither gets a margin of its own:
 * with one, the triangle stood too far right in its circle, which the user saw on the album and artist pages
 * (2026-12-05) and on Home (2026-12-11). tests/play-glyph.test.mjs keeps watch.
 */
export function PlayGlyph({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`fill-current ${className}`} aria-hidden>
      <path d="M6.75 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 6.75 5.14z" />
    </svg>
  );
}

export function PauseGlyph({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`fill-current ${className}`} aria-hidden>
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}
