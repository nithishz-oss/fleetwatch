/** Small ⓘ with a plain-English explanation on hover (and for screen readers). */
export function InfoTip({ text }: { text: string }) {
  return (
    <span title={text} aria-label={text} role="img" className="ml-1 cursor-help normal-case text-ink-3">
      ⓘ
    </span>
  );
}
