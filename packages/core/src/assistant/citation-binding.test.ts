import { describe, expect, it } from 'vitest';

import {
  assessCitationAccess,
  buildCitationTag,
  buildDocumentViewPage,
  expandCitationSource,
  parseCitationTags,
  resolveAnswerCitations,
  selectCitationFragment,
  verifyTaskIdentityBundle,
  type CitationEvidenceRecord,
  type DocumentVersionSnapshot,
} from './citation-binding';

const documentId = 'pg-doc-1';
const blockId = 'bl-old-refund';
const oldQuote = '退款时限：签收后 30 天内可申请无理由退款。';
const newQuote =
  '退款时限：签收后 7 天内可申请无理由退款；定制商品不支持退款。';

const oldDocument: DocumentVersionSnapshot = {
  documentId,
  rootId: 'sp-space-1',
  revision: 1_000_000_001,
  contentHash: 'hash-revision-1',
  blocks: [
    { id: 'bl-title', type: 'heading1', text: '退款政策' },
    { id: blockId, type: 'paragraph', text: oldQuote },
  ],
};

const newDocument: DocumentVersionSnapshot = {
  documentId,
  rootId: 'sp-space-1',
  revision: 1_000_000_002,
  contentHash: 'hash-revision-2',
  blocks: [
    { id: 'bl-title', type: 'heading1', text: '退款政策' },
    { id: blockId, type: 'paragraph', text: newQuote },
  ],
};

const permissionSnapshot = {
  userId: 'us-reviewer-1',
  workspaceId: 'wc-workspace-1',
  workspaceRole: 'collaborator',
  userStatus: 'active',
  nodeRole: 'editor',
  collaborationActive: true,
  permissionHash: 'permission-hash-1',
  checkedAt: '2026-12-07T01:00:00.000Z',
  decision: 'allowed' as const,
};

const fragment = selectCitationFragment({
  document: oldDocument,
  query: '退款政策需要多少天？',
});

const evidence: CitationEvidenceRecord = {
  id: 'ce-evidence-1',
  taskId: 'at-task-1',
  toolCallId: 'tc-tool-1',
  externalToolCallId: 'call-retrieval-1',
  workspaceId: 'wc-workspace-1',
  documentId,
  rootId: 'sp-space-1',
  revision: '1000000001',
  contentHash: oldDocument.contentHash,
  permissionHash: permissionSnapshot.permissionHash,
  blockId: fragment?.locator.blockId ?? blockId,
  startOffset: fragment?.locator.startOffset ?? 0,
  endOffset: fragment?.locator.endOffset ?? oldQuote.length,
  quote: oldQuote,
  sourceBlockText: oldQuote,
  locator: fragment?.locator ?? {
    blockId,
    startOffset: 0,
    endOffset: oldQuote.length,
    matchStrategy: 'exact-quote',
  },
  permissionSnapshot,
  state: 'completed',
  createdAt: '2026-12-07T01:00:01.000Z',
};

const tag = buildCitationTag({
  taskId: evidence.taskId,
  evidenceId: evidence.id,
  toolCallId: evidence.toolCallId,
  workspaceId: evidence.workspaceId,
  documentId,
  revision: evidence.revision,
  blockId: evidence.blockId,
  startOffset: evidence.startOffset,
  endOffset: evidence.endOffset,
  contentHash: evidence.contentHash,
  permissionHash: evidence.permissionHash,
  label: '1',
});

const answerText = `根据检索时的文档版本，退款期限是 30 天。${tag}`;

describe('citation version binding', () => {
  it('selects the exact fragment from the retrieved revision', () => {
    expect(fragment).not.toBeNull();
    expect(fragment?.quote).toBe(oldQuote);
    expect(fragment?.locator.blockId).toBe(blockId);
    expect(
      oldDocument.blocks
        .find((block) => block.id === blockId)
        ?.text.slice(
          fragment?.locator.startOffset ?? 0,
          fragment?.locator.endOffset ?? 0
        )
    ).toBe(oldQuote);
  });

  it('round-trips task, workspace, document, revision and fragment identity in the marker', () => {
    const [parsed] = parseCitationTags(answerText);
    expect(parsed).toMatchObject({
      taskId: 'at-task-1',
      evidenceId: 'ce-evidence-1',
      toolCallId: 'tc-tool-1',
      workspaceId: 'wc-workspace-1',
      documentId,
      revision: '1000000001',
      blockId,
      startOffset: 0,
      endOffset: oldQuote.length,
      contentHash: 'hash-revision-1',
      permissionHash: 'permission-hash-1',
    });
  });

  it('keeps the pinned citation after the document is revised', () => {
    const [resolution] = resolveAnswerCitations({
      answerText,
      evidenceById: new Map([[evidence.id, evidence]]),
      currentAccess: {
        userId: 'us-reviewer-1',
        workspaceId: 'wc-workspace-1',
        workspaceRole: 'collaborator',
        userStatus: 'active',
        workspaceStatus: 1,
        nodeRole: 'editor',
        collaborationActive: true,
      },
      currentDocumentRevision: newDocument.revision,
    });

    expect(resolution?.revisionChanged).toBe(true);
    expect(resolution?.access.allowed).toBe(true);
    expect(resolution?.canExpandSource).toBe(true);
    expect(resolution?.evidence?.quote).toBe(oldQuote);

    const page = buildDocumentViewPage({
      currentDocument: newDocument,
      resolvedCitations: resolution ? [resolution] : [],
    });

    expect(page.revision).toBe('1000000002');
    expect(page.containsText(newQuote)).toBe(true);
    expect(page.containsText(oldQuote)).toBe(false);
    expect(page.citationPanels[0]?.pinnedRevision).toBe('1000000001');
    expect(page.citationPanels[0]?.quote).toBe(oldQuote);
  });

  it('rebuilds the pinned source block and verifies the hash revision', () => {
    const expansion = expandCitationSource({
      evidence,
      currentAccess: {
        userId: 'us-reviewer-1',
        workspaceId: 'wc-workspace-1',
        workspaceRole: 'collaborator',
        userStatus: 'active',
      },
      pinnedDocument: oldDocument,
    });

    expect(expansion.allowed).toBe(true);
    if (expansion.allowed) {
      expect(expansion.revision).toBe('1000000001');
      expect(expansion.sourceBlockText).toBe(oldQuote);
      expect(expansion.pinnedDocumentAvailable).toBe(true);
    }
  });

  it('denies source expansion after workspace revocation while retaining evidence records', () => {
    const verdict = assessCitationAccess({
      evidence,
      current: {
        userId: 'us-reviewer-1',
        workspaceId: 'wc-workspace-1',
        workspaceRole: 'none',
        userStatus: 'removed',
      },
    });

    expect(verdict.allowed).toBe(false);
    if (!verdict.allowed) {
      expect(verdict.code).toBe('workspace_removed');
    }

    const expansion = expandCitationSource({
      evidence,
      currentAccess: {
        userId: 'us-reviewer-1',
        workspaceId: 'wc-workspace-1',
        workspaceRole: 'none',
        userStatus: 'removed',
      },
      pinnedDocument: oldDocument,
    });

    expect(expansion.allowed).toBe(false);
    if (!expansion.allowed) {
      expect(expansion.code).toBe('workspace_removed');
      expect('sourceBlockText' in expansion).toBe(false);
    }

    // The immutable ledger row is still present for audit/authorized recovery.
    expect(evidence.state).toBe('completed');
    expect(evidence.quote).toBe(oldQuote);
  });

  it('binds answer, citation record, tool result and evidence to one task identity', () => {
    const verification = verifyTaskIdentityBundle({
      task: {
        id: evidence.taskId,
        workspaceId: evidence.workspaceId,
        userId: permissionSnapshot.userId,
        query: '退款政策',
        status: 'failed',
        startedAt: '2026-12-07T01:00:00.000Z',
        completedAt: '2026-12-07T01:00:03.000Z',
        errorCode: 'model_unavailable',
        completedEvidenceIds: [evidence.id],
        partialAnswer: '根据检索结果，',
      },
      toolCalls: [
        {
          id: evidence.toolCallId,
          taskId: evidence.taskId,
          externalCallId: evidence.externalToolCallId ?? 'call-1',
          toolName: 'document.retrieve',
          status: 'completed',
          startedAt: '2026-12-07T01:00:00.500Z',
          completedAt: '2026-12-07T01:00:01.200Z',
          evidenceIds: [evidence.id],
          resultHash: 'tool-result-hash',
        },
      ],
      evidence: [evidence],
      citations: [
        {
          id: 'ci-citation-1',
          taskId: evidence.taskId,
          evidenceId: evidence.id,
          index: 0,
          tag,
          createdAt: '2026-12-07T01:00:02.000Z',
        },
      ],
      answerText,
    });

    expect(verification.valid).toBe(true);
    expect(verification.errors).toEqual([]);
  });
});
