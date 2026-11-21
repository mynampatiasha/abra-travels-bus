import React from 'react';

interface PlainTextBodyProps {
  content: string;
  className?: string;
}

/**
 * Plain text CMS content renderer.
 * Strictly escapes all HTML without dangerouslySetInnerHTML:
 * - Renders short lines or numbered sections as <h3> headings
 * - Renders paragraph blocks as <p>
 */
export function PlainTextBody({ content, className }: PlainTextBodyProps) {
  if (!content) return null;

  const normalized = content.replace(/\r\n/g, '\n');
  const sections = normalized
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const elements: React.ReactNode[] = [];

  sections.forEach((section, secIdx) => {
    const lines = section.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return;

    const firstLine = lines[0]!;
    const isHeading =
      firstLine.length <= 80 &&
      (/^(#+|\d+\.|\d+\)|\bsection\b|\bpart\b)/i.test(firstLine) ||
        (!/[.!?]$/.test(firstLine) && lines.length > 1));

    if (isHeading) {
      const headingText = firstLine.replace(/^#+\s*/, '');
      elements.push(<h3 key={`h-${secIdx}`}>{headingText}</h3>);

      const remainingLines = lines.slice(1);
      if (remainingLines.length > 0) {
        elements.push(
          <p key={`p-${secIdx}`}>
            {remainingLines.map((line, lineIdx) => (
              <React.Fragment key={lineIdx}>
                {lineIdx > 0 && <br />}
                {line}
              </React.Fragment>
            ))}
          </p>,
        );
      }
    } else {
      elements.push(
        <p key={`p-${secIdx}`}>
          {lines.map((line, lineIdx) => (
            <React.Fragment key={lineIdx}>
              {lineIdx > 0 && <br />}
              {line}
            </React.Fragment>
          ))}
        </p>,
      );
    }
  });

  return <div className={className}>{elements}</div>;
}
