import {
  expandCitationSource,
  normalizeRevision,
  resolveAnswerCitations,
  type AssistantCitationRecord,
  type AssistantTaskRecord,
  type AssistantToolCallRecord,
  type CitationEvidenceRecord,
  type CitationSourceExpansion,
  type CurrentCitationAccess,
  type ResolvedCitation,
} from '@colanode/core';
import { database } from '@colanode/server/data/database';
import type {
  SelectAssistantCitation,
  SelectAssistantCitationEvidence,
  SelectAssistantTask,
  SelectAssistantToolCall,
} from '@colanode/server/data/schema';
import type { WorkspaceContext } from '@colanode/server/types/api';

const readJson = <T>(value: unknown, fallback: T): T => {
  if (value === null || value === undefined) {
    return fallback;
  }
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
};

const toIsoString = (value: Date | string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

export const mapAssistantTask = (
  row: SelectAssistantTask
): AssistantTaskRecord => ({
  id: row.id,
  workspaceId: row.workspace_id,
  userId: row.user_id,
  conversationId: row.conversation_id ?? undefined,
  questionMessageId: row.question_message_id ?? undefined,
  answerMessageId: row.answer_message_id ?? undefined,
  query: row.query,
  status: row.status as AssistantTaskRecord['status'],
  startedAt: row.started_at.toISOString(),
  completedAt: toIsoString(row.completed_at) ?? undefined,
  errorCode: row.error_code ?? undefined,
  errorMessage: row.error_message ?? undefined,
  completedEvidenceIds: readJson<string[]>(row.completed_evidence_ids, []),
  partialAnswer: row.partial_answer ?? undefined,
});

export const mapAssistantToolCall = (
  row: SelectAssistantToolCall
): AssistantToolCallRecord => ({
  id: row.id,
  taskId: row.task_id,
  externalCallId: row.external_call_id,
  toolName: row.tool_name,
  status: row.status as AssistantToolCallRecord['status'],
  startedAt: row.started_at.toISOString(),
  completedAt: toIsoString(row.completed_at) ?? undefined,
  evidenceIds: readJson<string[]>(row.evidence_ids, []),
  resultHash: row.result_hash ?? undefined,
  errorCode: row.error_code ?? undefined,
  errorMessage: row.error_message ?? undefined,
});

export const mapCitationEvidence = (
  row: SelectAssistantCitationEvidence
): CitationEvidenceRecord => ({
  id: row.id,
  taskId: row.task_id,
  toolCallId: row.tool_call_id,
  workspaceId: row.workspace_id,
  documentId: row.document_id,
  rootId: row.root_id ?? undefined,
  revision: normalizeRevision(row.revision),
  contentHash: row.content_hash,
  permissionHash: row.permission_hash,
  blockId: row.block_id,
  startOffset: row.start_offset,
  endOffset: row.end_offset,
  quote: row.quote,
  sourceBlockText: row.source_block_text,
  locator: readJson(row.locator, {
    blockId: row.block_id,
    startOffset: row.start_offset,
    endOffset: row.end_offset,
    matchStrategy: 'exact-quote' as const,
  }),
  permissionSnapshot: readJson(row.permission_snapshot, {
    userId: '',
    workspaceId: row.workspace_id,
    workspaceRole: 'unknown',
    userStatus: 'active',
    permissionHash: row.permission_hash,
    checkedAt: row.created_at.toISOString(),
    decision: 'allowed' as const,
  }),
  state: row.state as CitationEvidenceRecord['state'],
  createdAt: row.created_at.toISOString(),
});

export const mapAssistantCitation = (
  row: SelectAssistantCitation
): AssistantCitationRecord => ({
  id: row.id,
  taskId: row.task_id,
  evidenceId: row.evidence_id,
  answerMessageId: row.answer_message_id ?? undefined,
  index: row.citation_index,
  tag: row.tag,
  createdAt: row.created_at.toISOString(),
});

export interface AssistantTaskBundle {
  task: AssistantTaskRecord;
  toolCalls: AssistantToolCallRecord[];
  evidence: CitationEvidenceRecord[];
  citations: AssistantCitationRecord[];
}

export const fetchAssistantTaskBundle = async (
  taskId: string,
  workspaceId: string
): Promise<AssistantTaskBundle | null> => {
  const taskRow = await database
    .selectFrom('assistant_tasks')
    .selectAll()
    .where('id', '=', taskId)
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst();

  if (!taskRow) {
    return null;
  }

  const [toolCallRows, evidenceRows, citationRows] = await Promise.all([
    database
      .selectFrom('assistant_tool_calls')
      .selectAll()
      .where('task_id', '=', taskId)
      .orderBy('started_at', 'asc')
      .execute(),
    database
      .selectFrom('assistant_citation_evidence')
      .selectAll()
      .where('task_id', '=', taskId)
      .orderBy('created_at', 'asc')
      .execute(),
    database
      .selectFrom('assistant_citations')
      .selectAll()
      .where('task_id', '=', taskId)
      .orderBy('citation_index', 'asc')
      .execute(),
  ]);

  return {
    task: mapAssistantTask(taskRow),
    toolCalls: toolCallRows.map(mapAssistantToolCall),
    evidence: evidenceRows.map(mapCitationEvidence),
    citations: citationRows.map(mapAssistantCitation),
  };
};

export const fetchCitationEvidenceRow = async (
  evidenceId: string,
  workspaceId: string
): Promise<SelectAssistantCitationEvidence | null> =>
  database
    .selectFrom('assistant_citation_evidence')
    .selectAll()
    .where('id', '=', evidenceId)
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst() ?? null;

export const buildCurrentCitationAccess = async (
  workspace: WorkspaceContext,
  evidence: CitationEvidenceRecord
): Promise<CurrentCitationAccess> => {
  const collaboration = evidence.rootId
    ? await database
        .selectFrom('collaborations')
        .selectAll()
        .where('node_id', '=', evidence.rootId)
        .where('collaborator_id', '=', workspace.user.id)
        .where('deleted_at', 'is', null)
        .executeTakeFirst()
    : undefined;

  return {
    userId: workspace.user.id,
    workspaceId: workspace.id,
    workspaceRole: workspace.user.role,
    userStatus: 'active',
    workspaceStatus: workspace.status,
    nodeRole: collaboration?.role ?? null,
    collaborationActive: Boolean(collaboration),
  };
};

export interface CitationSourceResult {
  evidence: CitationEvidenceRecord;
  expansion: CitationSourceExpansion;
}

export const resolveCitationSource = async (
  workspace: WorkspaceContext,
  evidenceId: string
): Promise<CitationSourceResult | { notFound: true }> => {
  const row = await fetchCitationEvidenceRow(evidenceId, workspace.id);
  if (!row) {
    return { notFound: true };
  }

  const evidence = mapCitationEvidence(row);
  const currentAccess = await buildCurrentCitationAccess(workspace, evidence);
  const expansion = expandCitationSource({ evidence, currentAccess });

  return { evidence, expansion };
};

export interface CitationResolutionResult {
  resolution: ResolvedCitation;
  evidence?: CitationEvidenceRecord;
}

export const resolveAssistantCitation = async (
  workspace: WorkspaceContext,
  citationId: string
): Promise<CitationResolutionResult | { notFound: true }> => {
  const citationRow = await database
    .selectFrom('assistant_citations as citations')
    .innerJoin('assistant_tasks as tasks', 'tasks.id', 'citations.task_id')
    .selectAll('citations')
    .where('citations.id', '=', citationId)
    .where('tasks.workspace_id', '=', workspace.id)
    .executeTakeFirst();

  if (!citationRow) {
    return { notFound: true };
  }

  const citation = mapAssistantCitation(citationRow);
  const evidenceRow = await fetchCitationEvidenceRow(
    citation.evidenceId,
    workspace.id
  );
  if (!evidenceRow) {
    return { notFound: true };
  }

  const evidence = mapCitationEvidence(evidenceRow);
  const currentAccess = await buildCurrentCitationAccess(workspace, evidence);
  const document = await database
    .selectFrom('documents')
    .select(['revision'])
    .where('id', '=', evidence.documentId)
    .executeTakeFirst();

  const [resolution] = resolveAnswerCitations({
    answerText: citation.tag,
    evidenceById: new Map([[evidence.id, evidence]]),
    currentAccess,
    currentDocumentRevision: document?.revision,
  });

  if (!resolution) {
    return { notFound: true };
  }

  return { resolution, evidence };
};

export const toCitationResolutionDto = (
  result: CitationResolutionResult
): Record<string, unknown> => {
  const { resolution, evidence } = result;
  return {
    taskId: resolution.taskId,
    evidenceId: resolution.evidenceId,
    toolCallId: resolution.toolCallId,
    documentId: resolution.documentId,
    revision: resolution.revision,
    blockId: resolution.blockId,
    startOffset: resolution.startOffset,
    endOffset: resolution.endOffset,
    contentHash: resolution.contentHash,
    permissionHash: resolution.permissionHash,
    label: resolution.label,
    access: resolution.access,
    canExpandSource: resolution.canExpandSource,
    currentRevision: resolution.currentRevision,
    revisionChanged: resolution.revisionChanged,
    quote: resolution.access.allowed ? evidence?.quote : undefined,
    sourceBlockText: resolution.access.allowed
      ? evidence?.sourceBlockText
      : undefined,
  };
};
