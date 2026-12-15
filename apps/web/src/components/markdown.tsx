import { Fragment, type ReactNode } from "react";

/** Tiny, safe markdown subset for campaign briefs: #/## headings, **bold**, paragraphs, "- " lists. No HTML passthrough. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>));
}

export function Markdown({ source, skipTitle = true }: { source: string; skipTitle?: boolean }) {
  // The page already shows the campaign title, so a leading "# Title" line is dropped by default.
  const body = skipTitle ? source.replace(/^# [^\n]*\n?/, "") : source;
  const blocks = body.split(/\n{2,}/).filter((b) => b.trim());
  return (
    <div className="max-w-prose space-y-3 text-[15px] leading-relaxed">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => l.startsWith("- ")))
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.slice(2))}</li>
              ))}
            </ul>
          );
        return (
          <Fragment key={i}>
            {lines.map((l, j) =>
              l.startsWith("## ") ? (
                <h3 key={j} className="text-base">
                  {inline(l.slice(3))}
                </h3>
              ) : l.startsWith("# ") ? (
                <h2 key={j} className="text-lg">
                  {inline(l.slice(2))}
                </h2>
              ) : l.trim() ? (
                <p key={j}>{inline(l)}</p>
              ) : null,
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
