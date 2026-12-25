import type { ComponentChildren } from 'preact';

/** The small Markdown subset used by docs/METHODS.md: headings, lists, paragraphs, bold and links. */
function inline(s: string): ComponentChildren[] {
  return s.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https:[^)]+\))/).map((part) => {
    if (part.startsWith('**')) return <strong>{part.slice(2, -2)}</strong>;
    const link = /^\[([^\]]+)\]\((https:[^)]+)\)$/.exec(part);
    return link ? <a href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a> : part;
  });
}

export function Markdown({ text }: { text: string }) {
  // A heading ends its block even without a blank line after it.
  const blocks = text.trim().replace(/^(#+ .*)$/gm, '$1\n').split(/\n{2,}/);
  return (
    <>
      {blocks.map((b) => {
        const lines = b.split('\n');
        if (b.startsWith('## ')) return <h3>{b.slice(3)}</h3>;
        if (b.startsWith('# ')) return null;
        if (/^- /.test(b)) return <ul>{lines.map((l) => <li>{inline(l.slice(2))}</li>)}</ul>;
        if (/^1\. /.test(b)) return <ol>{lines.map((l) => <li>{inline(l.replace(/^\d+\. /, ''))}</li>)}</ol>;
        return <p>{inline(b)}</p>;
      })}
    </>
  );
}
