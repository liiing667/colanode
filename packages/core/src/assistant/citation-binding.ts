/**
 * Framework-agnostic identity and version binding for assistant document citations.
 *
 * The assistant answer, citation marker, retrieval tool result and persisted
 * evidence all share one `taskId`. A citation points at an immutable document
 * revision and fragment captured during retrieval; later document edits create a
 * new revision instead of mutating the evidence. Permission is evaluated again
 * whenever the pinned source fragment is expanded.
 */

export const CITATION_TAG_NAME = 'colanode-citation';

export type AssistantTaskStatus =
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'partial';
export type AssistantToolStatus = 'running' | 'completed' | 'failed';
export type CitationEvidenceState = 'completed' | 'retained';

export type CitationAccessCode =
  | 'allowed'
  | 'workspace_mismatch'
  | 'workspace_removed'
  | 'workspace_role_none'
  | 'workspace_inactive'
  | 'node_collaboration_revoked'
  | 'evidence_not_found'
  | 'task_not_found';

export interface DocumentBlockSnapshot {
  id: string;
  parentId?: string | null;
  index?: string | null;
  type?: string;
  text: string;
}

export interface DocumentVersionSnapshot {
  documentId: string;
  rootId?: string;
  revision: number | string;
  contentHash: string;
  blocks: DocumentBlockSnapshot[];
  updatedAt?: string;
}

export interface CitationFragmentLocator {
  blockId: string;
  startOffset: number;
  endOffset: number;
  matchStrategy: 'exact-quote' | 'query-score';
}

export interface CitationPermissionSnapshot {
  userId: string;
  accountId?: string;
  workspaceId: string;
  workspaceRole: string;
  userStatus: string;
  workspaceStatus?: string | number;
  nodeRole?: string | null;
  collaborationActive?: boolean;
  permissionHash: string;
  checkedAt: string;
  decision: 'allowed';
}

export interface CitationEvidenceRecord {
  id: string;
  taskId: string;
  toolCallId: string;
  externalToolCallId?: string;
  workspaceId: string;
  documentId: string;
  rootId?: string;
  revision: string;
  contentHash: string;
  permissionHash: string;
  blockId: string;
  startOffset: number;
  endOffset: number;
  quote: string;
  /** Exact text of the containing block at the pinned revision. */
  sourceBlockText: string;
  locator: CitationFragmentLocator;
  permissionSnapshot: CitationPermissionSnapshot;
  state: CitationEvidenceState;
  createdAt: string;
}

export interface AssistantToolCallRecord {
  id: string;
  taskId: string;
  externalCallId: string;
  toolName: string;
  status: AssistantToolStatus;
  startedAt: string;
  completedAt?: string;
  evidenceIds: string[];
  resultHash?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface AssistantCitationRecord {
  id: string;
  taskId: string;
  evidenceId: string;
  answerMessageId?: string;
  index: number;
  tag: string;
  createdAt: string;
}

export interface AssistantTaskRecord {
  id: string;
  workspaceId: string;
  userId: string;
  conversationId?: string;
  questionMessageId?: string;
  answerMessageId?: string;
  query: string;
  status: AssistantTaskStatus;
  startedAt: string;
  completedAt?: string;
  errorCode?: string;
  errorMessage?: string;
  completedEvidenceIds: string[];
  partialAnswer?: string;
}

export interface CurrentCitationAccess {
  userId: string;
  workspaceId: string;
  workspaceRole: string;
  userStatus: string;
  workspaceStatus?: string | number;
  nodeRole?: string | null;
  collaborationActive?: boolean;
}

export type CitationAccessVerdict =
  | {
      allowed: true;
      code: 'allowed';
      reason: 'active_workspace_access';
      role: string;
    }
  | {
      allowed: false;
      code: Exclude<CitationAccessCode, 'allowed'>;
      message: string;
    };

export interface ParsedCitationTag {
  raw: string;
  startIndex: number;
  taskId: string;
  evidenceId: string;
  toolCallId: string;
  workspaceId: string;
  documentId: string;
  revision: string;
  blockId: string;
  startOffset: number;
  endOffset: number;
  contentHash: string;
  permissionHash: string;
  label: string;
}

export interface ResolvedCitation extends ParsedCitationTag {
  evidence?: CitationEvidenceRecord;
  access: CitationAccessVerdict;
  canExpandSource: boolean;
  currentRevision?: string;
  revisionChanged: boolean;
}

export type CitationSourceExpansion =
  | {
      allowed: true;
      evidenceId: string;
      taskId: string;
      documentId: string;
      revision: string;
      contentHash: string;
      locator: CitationFragmentLocator;
      quote: string;
      sourceBlockText: string;
      pinnedDocumentAvailable: boolean;
      access: Extract<CitationAccessVerdict, { allowed: true }>;
    }
  | {
      allowed: false;
      evidenceId?: string;
      taskId?: string;
      code: Exclude<CitationAccessCode, 'allowed'>;
      message: string;
    };

export interface DocumentViewCitationPanel {
  evidenceId: string;
  taskId: string;
  documentId: string;
  pinnedRevision: string;
  currentRevision?: string;
  revisionChanged: boolean;
  access: CitationAccessVerdict;
  canExpandSource: boolean;
  quote?: string;
  sourceBlockText?: string;
}

export interface DocumentViewPageModel {
  documentId: string;
  revision: string;
  contentHash: string;
  blocks: DocumentBlockSnapshot[];
  currentText: string;
  citationPanels: DocumentViewCitationPanel[];
  containsText: (text: string) => boolean;
}

export interface TaskIdentityBundle {
  task: AssistantTaskRecord;
  toolCalls: AssistantToolCallRecord[];
  evidence: CitationEvidenceRecord[];
  citations: AssistantCitationRecord[];
  answerText?: string;
}

export interface TaskIdentityVerification {
  taskId: string;
  valid: boolean;
  errors: string[];
}

export const normalizeRevision = (revision: number | string): string =>
  String(revision);

export const stableCanonicalDocument = (
  document: Pick<DocumentVersionSnapshot, 'documentId' | 'revision' | 'blocks'>
): string =>
  JSON.stringify({
    documentId: document.documentId,
    revision: normalizeRevision(document.revision),
    blocks: document.blocks.map((block) => [block.id, block.text]),
  });

const escapeXmlAttribute = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

const unescapeXml = (value: string): string =>
  value
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

export interface BuildCitationTagInput {
  taskId: string;
  evidenceId: string;
  toolCallId: string;
  workspaceId: string;
  documentId: string;
  revision: number | string;
  blockId: string;
  startOffset: number;
  endOffset: number;
  contentHash: string;
  permissionHash: string;
  label?: string;
}

export const buildCitationTag = (input: BuildCitationTagInput): string => {
  const attributes: Array<[string, string]> = [
    ['task-id', input.taskId],
    ['evidence-id', input.evidenceId],
    ['tool-call-id', input.toolCallId],
    ['workspace-id', input.workspaceId],
    ['document-id', input.documentId],
    ['revision', normalizeRevision(input.revision)],
    ['block-id', input.blockId],
    ['start', String(input.startOffset)],
    ['end', String(input.endOffset)],
    ['content-hash', input.contentHash],
    ['permission-hash', input.permissionHash],
  ];
  const attributeText = attributes
    .map(([name, value]) => `${name}="${escapeXmlAttribute(value)}"`)
    .join(' ');
  const label = escapeXmlAttribute(input.label ?? '1');
  return `<${CITATION_TAG_NAME} ${attributeText}>${label}</${CITATION_TAG_NAME}>`;
};

const parseAttributeMap = (attributeText: string): Map<string, string> => {
  const attributes = new Map<string, string>();
  const pattern = /([a-zA-Z-]+)="([^"]*)"/g;
  for (const match of attributeText.matchAll(pattern)) {
    const name = match[1];
    const value = match[2];
    if (name && value !== undefined) {
      attributes.set(name, unescapeXml(value));
    }
  }
  return attributes;
};

const toInteger = (value: string | undefined): number | null => {
  if (value === undefined || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
};

export const parseCitationTags = (answerText: string): ParsedCitationTag[] => {
  const pattern = new RegExp(
    `<${CITATION_TAG_NAME}\\b([^>]*)>([\\s\\S]*?)</${CITATION_TAG_NAME}>`,
    'g'
  );
  const tags: ParsedCitationTag[] = [];

  for (const match of answerText.matchAll(pattern)) {
    const raw = match[0];
    const startIndex = match.index ?? 0;
    const attributeText = match[1] ?? '';
    const label = unescapeXml(match[2] ?? '');
    const attrs = parseAttributeMap(attributeText);
    const startOffset = toInteger(attrs.get('start'));
    const endOffset = toInteger(attrs.get('end'));

    const required = [
      'task-id',
      'evidence-id',
      'tool-call-id',
      'workspace-id',
      'document-id',
      'revision',
      'block-id',
      'content-hash',
      'permission-hash',
    ] as const;
    const missing = required.some((name) => !attrs.get(name));

    if (
      missing ||
      startOffset === null ||
      endOffset === null ||
      endOffset < startOffset
    ) {
      continue;
    }

    tags.push({
      raw,
      startIndex,
      taskId: attrs.get('task-id') ?? '',
      evidenceId: attrs.get('evidence-id') ?? '',
      toolCallId: attrs.get('tool-call-id') ?? '',
      workspaceId: attrs.get('workspace-id') ?? '',
      documentId: attrs.get('document-id') ?? '',
      revision: attrs.get('revision') ?? '',
      blockId: attrs.get('block-id') ?? '',
      startOffset,
      endOffset,
      contentHash: attrs.get('content-hash') ?? '',
      permissionHash: attrs.get('permission-hash') ?? '',
      label,
    });
  }

  return tags;
};

const tokenizeQuery = (query: string): string[] => {
  const tokens: string[] = [];
  const asciiWords = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  tokens.push(...asciiWords);

  const cjkRuns = query.match(/[\u3400-\u9fff]+/g) ?? [];
  for (const run of cjkRuns) {
    // Unigrams give short mentions such as "天" a low-weight signal; bigrams
    // carry the stronger semantic match for Chinese phrases.
    for (const char of run) {
      tokens.push(char);
    }
    for (let index = 0; index < run.length - 1; index += 1) {
      tokens.push(run.slice(index, index + 2));
    }
  }

  return [...new Set(tokens)];
};

export const locateQuoteInBlock = (
  block: DocumentBlockSnapshot,
  quote: string
): CitationFragmentLocator | null => {
  const startOffset = block.text.indexOf(quote);
  if (startOffset < 0) {
    return null;
  }
  return {
    blockId: block.id,
    startOffset,
    endOffset: startOffset + quote.length,
    matchStrategy: 'exact-quote',
  };
};

export interface SelectCitationFragmentInput {
  document: DocumentVersionSnapshot;
  query: string;
  preferredQuote?: string;
  maxQuoteLength?: number;
}

export interface SelectedCitationFragment {
  block: DocumentBlockSnapshot;
  quote: string;
  locator: CitationFragmentLocator;
  score: number;
}

const trimWindowToSentence = (text: string, start: number, end: number) => {
  const before = text.slice(0, start);
  const sentenceStarts = [...before.matchAll(/[。！？!?\n；;]/g)];
  const lastBoundary = sentenceStarts.at(-1);
  let windowStart = start;
  if (lastBoundary && lastBoundary.index !== undefined) {
    windowStart = lastBoundary.index + 1;
  }

  const after = text.slice(end);
  const sentenceEnd = after.match(/[。！？!?\n；;]/);
  let windowEnd = end;
  if (sentenceEnd?.index !== undefined) {
    windowEnd = end + sentenceEnd.index + 1;
  }

  return {
    start: Math.max(0, windowStart),
    end: Math.min(text.length, windowEnd),
  };
};

export const selectCitationFragment = (
  input: SelectCitationFragmentInput
): SelectedCitationFragment | null => {
  const maxQuoteLength = input.maxQuoteLength ?? 180;

  if (input.preferredQuote) {
    for (const block of input.document.blocks) {
      const locator = locateQuoteInBlock(block, input.preferredQuote);
      if (locator) {
        return {
          block,
          quote: input.preferredQuote,
          locator,
          score: Number.MAX_SAFE_INTEGER,
        };
      }
    }
    return null;
  }

  const terms = tokenizeQuery(input.query);
  let best: {
    block: DocumentBlockSnapshot;
    score: number;
    matchIndex: number;
  } | null = null;

  for (const block of input.document.blocks) {
    const normalized = block.text.toLowerCase();
    let score = 0;
    let matchIndex = block.text.length;
    for (const term of terms) {
      if (!term) {
        continue;
      }
      const lowerTerm = term.toLowerCase();
      let from = 0;
      while (true) {
        const index = normalized.indexOf(lowerTerm, from);
        if (index < 0) {
          break;
        }
        score += term.length >= 2 ? 2 : 1;
        matchIndex = Math.min(matchIndex, index);
        from = index + lowerTerm.length;
      }
    }

    // A question asking for a duration/quantity should prefer a content block
    // that contains an actual value over a short heading that merely repeats
    // the topic words. The ordinary lexical score still decides non-QA queries.
    const hasQuestionIntent =
      /(多少|几天|多久|几时|什么时候|如何|怎么|怎样|哪些|什么|是否|能不能|可以吗|[?？])/.test(
        input.query
      );
    const hasAnswerValue =
      /\d+(?:\.\d+)?\s*(?:天|日|小时|分钟|秒|周|月|年|%|元|块|个|次|条|页|人|件)/.test(
        block.text
      );
    if (hasQuestionIntent && hasAnswerValue) {
      score += 6;
    }

    if (score > 0 && (!best || score > best.score)) {
      best = { block, score, matchIndex };
    }
  }

  if (!best) {
    return null;
  }

  const blockText = best.block.text;
  let start = Math.max(0, best.matchIndex - 24);
  let end = Math.min(blockText.length, start + maxQuoteLength);
  if (end - start < maxQuoteLength && blockText.length <= maxQuoteLength) {
    start = 0;
    end = blockText.length;
  } else {
    const window = trimWindowToSentence(blockText, start, end);
    start = window.start;
    end = window.end;
  }

  const quote = blockText.slice(start, end).trim();
  const actualStart = blockText.indexOf(quote, start);
  const locator: CitationFragmentLocator = {
    blockId: best.block.id,
    startOffset: actualStart >= 0 ? actualStart : start,
    endOffset: (actualStart >= 0 ? actualStart : start) + quote.length,
    matchStrategy: 'query-score',
  };

  return { block: best.block, quote, locator, score: best.score };
};

export const assessCitationAccess = (input: {
  evidence: Pick<CitationEvidenceRecord, 'workspaceId' | 'permissionSnapshot'>;
  current: CurrentCitationAccess;
}): CitationAccessVerdict => {
  const { evidence, current } = input;

  if (current.workspaceId !== evidence.workspaceId) {
    return {
      allowed: false,
      code: 'workspace_mismatch',
      message: 'The citation belongs to a different workspace.',
    };
  }

  if (current.userStatus === 'removed' || current.userStatus === '2') {
    return {
      allowed: false,
      code: 'workspace_removed',
      message: 'The collaborator has been removed from this workspace.',
    };
  }

  if (current.workspaceRole === 'none' || !current.workspaceRole) {
    return {
      allowed: false,
      code: 'workspace_role_none',
      message: 'The current account no longer has a workspace role.',
    };
  }

  if (current.workspaceStatus === 'inactive' || current.workspaceStatus === 2) {
    return {
      allowed: false,
      code: 'workspace_inactive',
      message: 'The workspace is inactive.',
    };
  }

  if (
    evidence.permissionSnapshot.nodeRole &&
    current.collaborationActive === false
  ) {
    return {
      allowed: false,
      code: 'node_collaboration_revoked',
      message: 'Access to the referenced document has been revoked.',
    };
  }

  return {
    allowed: true,
    code: 'allowed',
    reason: 'active_workspace_access',
    role: current.workspaceRole,
  };
};

export interface ResolveAnswerCitationsInput {
  answerText: string;
  evidenceById: ReadonlyMap<string, CitationEvidenceRecord>;
  currentAccess: CurrentCitationAccess;
  currentDocumentRevision?: number | string;
}

export const resolveAnswerCitations = (
  input: ResolveAnswerCitationsInput
): ResolvedCitation[] => {
  const currentRevision =
    input.currentDocumentRevision === undefined
      ? undefined
      : normalizeRevision(input.currentDocumentRevision);

  return parseCitationTags(input.answerText).map((tag) => {
    const evidence = input.evidenceById.get(tag.evidenceId);
    const access: CitationAccessVerdict = evidence
      ? assessCitationAccess({ evidence, current: input.currentAccess })
      : {
          allowed: false,
          code: 'evidence_not_found',
          message: 'The retained citation evidence could not be found.',
        };

    const revisionChanged =
      currentRevision !== undefined && tag.revision !== currentRevision;

    return {
      ...tag,
      evidence,
      access,
      canExpandSource: access.allowed && Boolean(evidence),
      currentRevision,
      revisionChanged,
    };
  });
};

export const expandCitationSource = (input: {
  evidence: CitationEvidenceRecord;
  currentAccess: CurrentCitationAccess;
  pinnedDocument?: DocumentVersionSnapshot;
}): CitationSourceExpansion => {
  const access = assessCitationAccess({
    evidence: input.evidence,
    current: input.currentAccess,
  });

  if (!access.allowed) {
    return {
      allowed: false,
      evidenceId: input.evidence.id,
      taskId: input.evidence.taskId,
      code: access.code,
      message: access.message,
    };
  }

  const { evidence, pinnedDocument } = input;
  let sourceBlockText = evidence.sourceBlockText;
  let pinnedDocumentAvailable = false;

  if (
    pinnedDocument &&
    pinnedDocument.documentId === evidence.documentId &&
    normalizeRevision(pinnedDocument.revision) === evidence.revision
  ) {
    const block = pinnedDocument.blocks.find(
      (candidate) => candidate.id === evidence.blockId
    );
    if (block) {
      const sliced = block.text.slice(evidence.startOffset, evidence.endOffset);
      if (sliced === evidence.quote) {
        sourceBlockText = block.text;
        pinnedDocumentAvailable = true;
      }
    }
  }

  return {
    allowed: true,
    evidenceId: evidence.id,
    taskId: evidence.taskId,
    documentId: evidence.documentId,
    revision: evidence.revision,
    contentHash: evidence.contentHash,
    locator: evidence.locator,
    quote: evidence.quote,
    sourceBlockText,
    pinnedDocumentAvailable,
    access,
  };
};

export const buildDocumentViewPage = (input: {
  currentDocument: DocumentVersionSnapshot;
  resolvedCitations?: ResolvedCitation[];
}): DocumentViewPageModel => {
  const currentText = input.currentDocument.blocks
    .map((block) => block.text)
    .join('\n');

  const citationPanels: DocumentViewCitationPanel[] = (
    input.resolvedCitations ?? []
  ).map((citation) => ({
    evidenceId: citation.evidenceId,
    taskId: citation.taskId,
    documentId: citation.documentId,
    pinnedRevision: citation.revision,
    currentRevision: citation.currentRevision,
    revisionChanged: citation.revisionChanged,
    access: citation.access,
    canExpandSource: citation.canExpandSource,
    quote: citation.access.allowed ? citation.evidence?.quote : undefined,
    sourceBlockText: citation.access.allowed
      ? citation.evidence?.sourceBlockText
      : undefined,
  }));

  return {
    documentId: input.currentDocument.documentId,
    revision: normalizeRevision(input.currentDocument.revision),
    contentHash: input.currentDocument.contentHash,
    blocks: input.currentDocument.blocks,
    currentText,
    citationPanels,
    containsText: (text: string) => currentText.includes(text),
  };
};

export const verifyTaskIdentityBundle = (
  bundle: TaskIdentityBundle
): TaskIdentityVerification => {
  const { task, toolCalls, evidence, citations, answerText } = bundle;
  const errors: string[] = [];

  for (const toolCall of toolCalls) {
    if (toolCall.taskId !== task.id) {
      errors.push(
        `Tool call ${toolCall.id} belongs to task ${toolCall.taskId}, expected ${task.id}`
      );
    }
    for (const evidenceId of toolCall.evidenceIds) {
      if (!evidence.some((item) => item.id === evidenceId)) {
        errors.push(
          `Tool call ${toolCall.id} references missing evidence ${evidenceId}`
        );
      }
    }
  }

  for (const item of evidence) {
    if (item.taskId !== task.id) {
      errors.push(
        `Evidence ${item.id} belongs to task ${item.taskId}, expected ${task.id}`
      );
    }
    if (!toolCalls.some((toolCall) => toolCall.id === item.toolCallId)) {
      errors.push(`Evidence ${item.id} has no matching tool result`);
    }
    if (!task.completedEvidenceIds.includes(item.id)) {
      errors.push(
        `Task ${task.id} did not retain completed evidence ${item.id}`
      );
    }
  }

  for (const citation of citations) {
    if (citation.taskId !== task.id) {
      errors.push(
        `Citation ${citation.id} belongs to task ${citation.taskId}, expected ${task.id}`
      );
    }
    if (!evidence.some((item) => item.id === citation.evidenceId)) {
      errors.push(`Citation ${citation.id} references missing evidence`);
    }
    const parsed = parseCitationTags(citation.tag)[0];
    if (
      !parsed ||
      parsed.taskId !== task.id ||
      parsed.evidenceId !== citation.evidenceId
    ) {
      errors.push(`Citation ${citation.id} tag does not match its record`);
    }
  }

  if (answerText !== undefined) {
    const tags = parseCitationTags(answerText);
    if (tags.length === 0 && citations.length > 0) {
      errors.push('Answer text contains no parseable citation markers');
    }
    for (const tag of tags) {
      if (tag.taskId !== task.id) {
        errors.push(`Answer marker ${tag.evidenceId} has task ${tag.taskId}`);
      }
    }
  }

  return { taskId: task.id, valid: errors.length === 0, errors };
};
