import { Fragment, useMemo, type ReactNode } from 'react';

import { parseCitationTags } from '@colanode/core';
import { cn } from '@colanode/ui/lib/utils';

interface CitationTagTextProps {
  text: string;
  className?: string;
}

export const CitationTagText = ({ text, className }: CitationTagTextProps) => {
  const tags = useMemo(() => parseCitationTags(text), [text]);

  if (tags.length === 0) {
    return <>{text}</>;
  }

  const segments: ReactNode[] = [];
  let cursor = 0;

  tags.forEach((tag, index) => {
    if (tag.startIndex > cursor) {
      segments.push(text.slice(cursor, tag.startIndex));
    }

    const href = `/${tag.workspaceId}/${
      tag.documentId
    }?citationEvidenceId=${encodeURIComponent(
      tag.evidenceId
    )}&assistantTaskId=${encodeURIComponent(tag.taskId)}`;

    segments.push(
      <a
        key={`${tag.evidenceId}-${index}`}
        href={href}
        data-testid="assistant-citation-chip"
        data-task-id={tag.taskId}
        data-evidence-id={tag.evidenceId}
        data-document-id={tag.documentId}
        data-revision={tag.revision}
        title={`引用证据 ${tag.evidenceId} · 文档版本 ${tag.revision} · 片段 ${tag.blockId}:${tag.startOffset}-${tag.endOffset}`}
        className={cn(
          'mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded border border-primary/30 bg-primary/10 px-1 align-baseline text-[10px] font-semibold leading-none text-primary transition-colors hover:bg-primary/20',
          'no-underline'
        )}
      >
        {tag.label || String(index + 1)}
      </a>
    );

    cursor = tag.startIndex + tag.raw.length;
  });

  segments.push(text.slice(cursor));

  return (
    <span className={cn('break-words', className)}>
      {segments.map((segment, index) => (
        <Fragment key={index}>{segment}</Fragment>
      ))}
    </span>
  );
};
