import { Lock, Quote, ShieldAlert, History } from 'lucide-react';

import type { DocumentViewCitationPanel } from '@colanode/core';
import { Button } from '@colanode/ui/components/ui/button';
import { cn } from '@colanode/ui/lib/utils';

interface CitationEvidencePanelProps {
  panel: DocumentViewCitationPanel;
  expanded?: boolean;
  onExpandSource?: (panel: DocumentViewCitationPanel) => void;
  className?: string;
}

export const CitationEvidencePanel = ({
  panel,
  expanded = false,
  onExpandSource,
  className,
}: CitationEvidencePanelProps) => {
  const access = panel.access;
  const denied = !access.allowed;

  return (
    <section
      data-testid="citation-evidence-panel"
      data-evidence-id={panel.evidenceId}
      data-task-id={panel.taskId}
      data-access={denied ? 'denied' : 'allowed'}
      data-revision-changed={panel.revisionChanged ? 'true' : 'false'}
      className={cn(
        'rounded-lg border bg-card p-3 text-sm shadow-sm',
        denied ? 'border-destructive/40 bg-destructive/5' : 'border-border',
        className
      )}
    >
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <Quote className="size-4 text-primary" aria-hidden />
        <span className="font-medium">
          引用证据 · 文档版本 r{panel.pinnedRevision}
        </span>
        {panel.revisionChanged && (
          <span
            data-testid="citation-revision-changed"
            className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
          >
            <History className="size-3" aria-hidden />
            当前文档 r{panel.currentRevision}
          </span>
        )}
        {denied && (
          <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
            <Lock className="size-3" aria-hidden />
            访问已撤销
          </span>
        )}
      </header>

      <dl className="mb-2 grid gap-1 text-xs text-muted-foreground">
        <div className="flex gap-2">
          <dt>任务身份</dt>
          <dd className="font-mono" data-testid="citation-task-id">
            {panel.taskId}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt>证据</dt>
          <dd className="font-mono">{panel.evidenceId}</dd>
        </div>
        <div className="flex gap-2">
          <dt>文档</dt>
          <dd className="font-mono">{panel.documentId}</dd>
        </div>
      </dl>

      {denied ? (
        <div
          data-testid="citation-source-denied"
          className="flex items-start gap-2 rounded-md border border-destructive/30 bg-background p-2 text-sm text-destructive"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{access.allowed ? '' : access.message}</span>
        </div>
      ) : (
        <>
          {panel.quote && (
            <blockquote
              data-testid="citation-pinned-quote"
              className="border-l-2 border-primary/40 pl-3 italic text-foreground"
            >
              {panel.quote}
            </blockquote>
          )}

          {expanded && panel.sourceBlockText && (
            <pre
              data-testid="citation-source-block"
              className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 font-sans text-xs leading-relaxed"
            >
              {panel.sourceBlockText}
            </pre>
          )}

          {onExpandSource && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => onExpandSource(panel)}
              aria-expanded={expanded}
              data-testid="citation-expand-source"
            >
              {expanded ? '收起引用原文' : '展开引用原文'}
            </Button>
          )}
        </>
      )}
    </section>
  );
};
