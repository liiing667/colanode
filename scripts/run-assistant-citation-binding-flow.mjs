import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DatabaseSync } from 'node:sqlite';

import {
  buildCitationTag,
  buildDocumentViewPage,
  expandCitationSource,
  parseCitationTags,
  resolveAnswerCitations,
  selectCitationFragment,
  stableCanonicalDocument,
  verifyTaskIdentityBundle,
} from '../packages/core/src/assistant/citation-binding.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outputDir = join(root, 'artifacts', 'assistant-citation-evidence-flow');
const dbPath = join(outputDir, 'citation-evidence-flow.sqlite');
const reportPath = join(outputDir, 'citation-evidence-flow-report.json');

mkdirSync(outputDir, { recursive: true });
rmSync(dbPath, { force: true });
rmSync(`${dbPath}-wal`, { force: true });
rmSync(`${dbPath}-shm`, { force: true });

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
  CREATE TABLE document_versions (
    document_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    content_hash TEXT NOT NULL,
    content_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (document_id, revision)
  );
  CREATE TABLE workspace_users (
    user_id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    role TEXT NOT NULL,
    status TEXT NOT NULL
  );
  CREATE TABLE assistant_tasks (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    conversation_id TEXT,
    question_message_id TEXT,
    answer_message_id TEXT,
    query TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    error_code TEXT,
    error_message TEXT,
    completed_evidence_ids TEXT NOT NULL DEFAULT '[]',
    partial_answer TEXT
  );
  CREATE TABLE assistant_tool_calls (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    external_call_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    evidence_ids TEXT NOT NULL DEFAULT '[]',
    result_hash TEXT,
    error_code TEXT,
    error_message TEXT
  );
  CREATE TABLE assistant_citation_evidence (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    tool_call_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    root_id TEXT,
    revision INTEGER NOT NULL,
    content_hash TEXT NOT NULL,
    permission_hash TEXT NOT NULL,
    block_id TEXT NOT NULL,
    start_offset INTEGER NOT NULL,
    end_offset INTEGER NOT NULL,
    quote TEXT NOT NULL,
    source_block_text TEXT NOT NULL,
    locator TEXT NOT NULL,
    permission_snapshot TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'completed',
    created_at TEXT NOT NULL
  );
  CREATE TABLE assistant_citations (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    evidence_id TEXT NOT NULL,
    answer_message_id TEXT,
    citation_index INTEGER NOT NULL,
    tag TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

const checks = [];
const events = [];
const check = (name, passed, detail = undefined) => {
  checks.push({ name, passed: Boolean(passed), ...(detail ? { detail } : {}) });
  if (!passed) {
    throw new Error(
      `Check failed: ${name}${detail ? ` — ${JSON.stringify(detail)}` : ''}`
    );
  }
};
const event = (phase, message, data = undefined) => {
  events.push({
    at: new Date().toISOString(),
    phase,
    message,
    ...(data ? { data } : {}),
  });
  console.log(`[${phase}] ${message}`);
};
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const json = (value) => JSON.stringify(value);

const workspaceId = 'wc-69088-citation';
const ownerUserId = 'us-69088-owner';
const reviewerUserId = 'us-69088-reviewer';
const reviewerAccountId = 'ac-69088-reviewer';
const documentId = 'pg-69088-refund-policy';
const rootId = 'sp-69088-refund-space';
const titleBlockId = 'bl-69088-title';
const paragraphBlockId = 'bl-69088-refund-paragraph';
const oldRevision = 1_000_000_001;
const newRevision = 1_000_000_002;
const oldQuote = '退款时限：签收后 30 天内可申请无理由退款。';
const newQuote =
  '退款时限：签收后 7 天内可申请无理由退款；定制商品不支持退款。';
const retrievalQuery = '退款政策里的退款时限是多少天？';

db.prepare(
  `INSERT INTO workspace_users (user_id, workspace_id, account_id, role, status)
   VALUES (?, ?, ?, ?, ?)`
).run(ownerUserId, workspaceId, 'ac-69088-owner', 'owner', 'active');
db.prepare(
  `INSERT INTO workspace_users (user_id, workspace_id, account_id, role, status)
   VALUES (?, ?, ?, ?, ?)`
).run(reviewerUserId, workspaceId, reviewerAccountId, 'collaborator', 'active');

const makeDocument = (revision, quote, hashOverride) => ({
  documentId,
  rootId,
  revision,
  contentHash:
    hashOverride ??
    sha256(
      stableCanonicalDocument({
        documentId,
        revision,
        blocks: [
          { id: titleBlockId, type: 'heading1', text: '退款政策' },
          { id: paragraphBlockId, type: 'paragraph', text: quote },
        ],
      })
    ),
  blocks: [
    { id: titleBlockId, type: 'heading1', text: '退款政策' },
    { id: paragraphBlockId, type: 'paragraph', text: quote },
  ],
  updatedAt: new Date('2026-12-07T01:00:00.000Z').toISOString(),
});

const oldDocument = makeDocument(
  oldRevision,
  oldQuote,
  'sha256-old-revision-1'
);
const newDocument = makeDocument(
  newRevision,
  newQuote,
  'sha256-revised-revision-2'
);

const insertDocumentVersion = (doc, createdAt) => {
  db.prepare(
    `INSERT INTO document_versions (document_id, revision, content_hash, content_json, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(doc.documentId, doc.revision, doc.contentHash, json(doc), createdAt);
};
insertDocumentVersion(oldDocument, '2026-12-07T00:59:50.000Z');

const permissionHash = sha256(
  json({
    userId: reviewerUserId,
    workspaceId,
    role: 'collaborator',
    status: 'active',
    nodeRole: 'editor',
  })
);
const permissionSnapshot = {
  userId: reviewerUserId,
  accountId: reviewerAccountId,
  workspaceId,
  workspaceRole: 'collaborator',
  userStatus: 'active',
  workspaceStatus: 'active',
  nodeRole: 'editor',
  collaborationActive: true,
  permissionHash,
  checkedAt: '2026-12-07T01:00:00.200Z',
  decision: 'allowed',
};
const activeAccess = {
  userId: reviewerUserId,
  workspaceId,
  workspaceRole: 'collaborator',
  userStatus: 'active',
  workspaceStatus: 'active',
  nodeRole: 'editor',
  collaborationActive: true,
};

const mainTaskId = 'at-69088-main-flow';
const mainToolCallId = 'tc-69088-document-retrieve';
const mainEvidenceId = 'ce-69088-old-revision-evidence';
const mainCitationId = 'ci-69088-answer-citation';
const answerMessageId = 'ms-69088-assistant-answer';

event('task-start', '创建共同任务身份', {
  taskId: mainTaskId,
  query: retrievalQuery,
});
db.prepare(
  `INSERT INTO assistant_tasks
    (id, workspace_id, user_id, conversation_id, question_message_id, answer_message_id,
     query, status, started_at, completed_at, error_code, error_message,
     completed_evidence_ids, partial_answer)
   VALUES (?, ?, ?, ?, ?, NULL, ?, 'running', ?, NULL, NULL, NULL, '[]', NULL)`
).run(
  mainTaskId,
  workspaceId,
  reviewerUserId,
  'ct-69088-refund-chat',
  'ms-69088-user-question',
  retrievalQuery,
  '2026-12-07T01:00:00.000Z'
);

db.prepare(
  `INSERT INTO assistant_tool_calls
    (id, task_id, workspace_id, external_call_id, tool_name, status, started_at,
     completed_at, evidence_ids, result_hash, error_code, error_message)
   VALUES (?, ?, ?, ?, 'document.retrieve', 'running', ?, NULL, '[]', NULL, NULL, NULL)`
).run(
  mainToolCallId,
  mainTaskId,
  workspaceId,
  'call_69088_retrieve_001',
  '2026-12-07T01:00:00.100Z'
);

event('retrieval', '助手检索文档 v1 片段');
const selection = selectCitationFragment({
  document: oldDocument,
  query: retrievalQuery,
});
check(
  'retrieval selects the deleted old paragraph',
  selection?.quote === oldQuote,
  {
    selectedQuote: selection?.quote,
    locator: selection?.locator,
  }
);

const mainEvidence = {
  id: mainEvidenceId,
  taskId: mainTaskId,
  toolCallId: mainToolCallId,
  externalToolCallId: 'call_69088_retrieve_001',
  workspaceId,
  documentId,
  rootId,
  revision: String(oldRevision),
  contentHash: oldDocument.contentHash,
  permissionHash,
  blockId: paragraphBlockId,
  startOffset: selection.locator.startOffset,
  endOffset: selection.locator.endOffset,
  quote: oldQuote,
  sourceBlockText: oldQuote,
  locator: selection.locator,
  permissionSnapshot,
  state: 'completed',
  createdAt: '2026-12-07T01:00:00.800Z',
};

db.prepare(
  `INSERT INTO assistant_citation_evidence
    (id, task_id, tool_call_id, workspace_id, document_id, root_id, revision,
     content_hash, permission_hash, block_id, start_offset, end_offset, quote,
     source_block_text, locator, permission_snapshot, state, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
).run(
  mainEvidence.id,
  mainEvidence.taskId,
  mainEvidence.toolCallId,
  mainEvidence.workspaceId,
  mainEvidence.documentId,
  mainEvidence.rootId,
  oldRevision,
  mainEvidence.contentHash,
  mainEvidence.permissionHash,
  mainEvidence.blockId,
  mainEvidence.startOffset,
  mainEvidence.endOffset,
  mainEvidence.quote,
  mainEvidence.sourceBlockText,
  json(mainEvidence.locator),
  json(mainEvidence.permissionSnapshot),
  mainEvidence.createdAt
);

const toolResultHash = sha256(
  json({
    evidenceIds: [mainEvidenceId],
    quote: oldQuote,
    revision: oldRevision,
  })
);
db.prepare(
  `UPDATE assistant_tool_calls
   SET status = 'completed', completed_at = ?, evidence_ids = ?, result_hash = ?
   WHERE id = ?`
).run(
  '2026-12-07T01:00:01.000Z',
  json([mainEvidenceId]),
  toolResultHash,
  mainToolCallId
);
db.prepare(
  `UPDATE assistant_tasks SET completed_evidence_ids = ? WHERE id = ?`
).run(json([mainEvidenceId]), mainTaskId);

event(
  'document-revision',
  '检索完成后立即修订文档到 v2：删除 30 天段落，写入 7 天/定制商品条款'
);
insertDocumentVersion(newDocument, '2026-12-07T01:00:01.500Z');
db.prepare(`UPDATE assistant_tasks SET status = 'running' WHERE id = ?`).run(
  mainTaskId
);

const citationTag = buildCitationTag({
  taskId: mainTaskId,
  evidenceId: mainEvidenceId,
  toolCallId: mainToolCallId,
  workspaceId,
  documentId,
  revision: mainEvidence.revision,
  blockId: mainEvidence.blockId,
  startOffset: mainEvidence.startOffset,
  endOffset: mainEvidence.endOffset,
  contentHash: mainEvidence.contentHash,
  permissionHash: mainEvidence.permissionHash,
  label: '1',
});
const answerText = `根据助手在文档修订前检索并固定的版本（r${oldRevision}），退款时限为 30 天；该回答引用的是检索时刻的证据。${citationTag}`;
const parsedTags = parseCitationTags(answerText);
check(
  'answer contains one parseable version-bound citation marker',
  parsedTags.length === 1,
  parsedTags[0]
);

db.prepare(
  `INSERT INTO assistant_citations
    (id, task_id, evidence_id, answer_message_id, citation_index, tag, created_at)
   VALUES (?, ?, ?, ?, 0, ?, ?)`
).run(
  mainCitationId,
  mainTaskId,
  mainEvidenceId,
  answerMessageId,
  citationTag,
  '2026-12-07T01:00:02.200Z'
);
db.prepare(
  `UPDATE assistant_tasks
   SET status = 'succeeded', answer_message_id = ?, completed_at = ?
   WHERE id = ?`
).run(answerMessageId, '2026-12-07T01:00:02.400Z', mainTaskId);

event('answer-published', '回答与引用记录写入同一任务身份');

const evidenceById = new Map([[mainEvidenceId, mainEvidence]]);
const activeResolutions = resolveAnswerCitations({
  answerText,
  evidenceById,
  currentAccess: activeAccess,
  currentDocumentRevision: newRevision,
});
const activeResolution = activeResolutions[0];
check(
  'answer citation resolves to pinned revision 1 after revision',
  Boolean(activeResolution),
  activeResolution
);
check(
  'citation reports revision changed to current v2',
  activeResolution.revisionChanged === true,
  {
    pinned: activeResolution?.revision,
    current: activeResolution?.currentRevision,
  }
);
check(
  'active reviewer can expand pinned evidence',
  activeResolution?.canExpandSource === true
);
check(
  'resolved quote is the deleted old paragraph',
  activeResolution?.evidence?.quote === oldQuote
);

const documentViewPage = buildDocumentViewPage({
  currentDocument: newDocument,
  resolvedCitations: activeResolutions,
});
check(
  'document view page shows revised v2',
  documentViewPage.revision === String(newRevision)
);
check(
  'document view page contains new 7-day clause',
  documentViewPage.containsText(newQuote)
);
check(
  'document view page no longer contains deleted 30-day paragraph',
  !documentViewPage.containsText(oldQuote)
);
const pagePanel = documentViewPage.citationPanels[0];
check(
  'document view citation panel binds old evidence revision',
  pagePanel?.pinnedRevision === String(oldRevision)
);
check(
  'document view panel shows old fragment as pinned evidence',
  pagePanel?.quote === oldQuote
);
check(
  'document view panel flags version mismatch',
  pagePanel?.revisionChanged === true
);

const pinnedExpansion = expandCitationSource({
  evidence: mainEvidence,
  currentAccess: activeAccess,
  pinnedDocument: oldDocument,
});
check(
  'citation source expansion returns pinned v1 block',
  pinnedExpansion.allowed === true,
  pinnedExpansion
);
if (pinnedExpansion.allowed) {
  check(
    'pinned expansion hash/revision match',
    pinnedExpansion.revision === String(oldRevision) &&
      pinnedExpansion.contentHash === oldDocument.contentHash &&
      pinnedExpansion.sourceBlockText === oldQuote &&
      pinnedExpansion.pinnedDocumentAvailable === true
  );
}

const wrongCurrentExpansion = expandCitationSource({
  evidence: mainEvidence,
  currentAccess: activeAccess,
  pinnedDocument: newDocument,
});
check(
  'current v2 document is not substituted for pinned v1 source',
  wrongCurrentExpansion.allowed &&
    wrongCurrentExpansion.pinnedDocumentAvailable === false &&
    wrongCurrentExpansion.sourceBlockText === oldQuote,
  wrongCurrentExpansion
);

const citationDeepLink = `/${workspaceId}/${documentId}?citationEvidenceId=${mainEvidenceId}&assistantTaskId=${mainTaskId}`;
check(
  'citation deep link points to document view with evidence identity',
  citationDeepLink.startsWith(`/${workspaceId}/${documentId}?`) &&
    citationDeepLink.includes(`citationEvidenceId=${mainEvidenceId}`) &&
    citationDeepLink.includes(`assistantTaskId=${mainTaskId}`),
  { href: citationDeepLink }
);

const loadTaskBundle = (taskId) => {
  const taskRow = db
    .prepare('SELECT * FROM assistant_tasks WHERE id = ?')
    .get(taskId);
  const toolRows = db
    .prepare(
      'SELECT * FROM assistant_tool_calls WHERE task_id = ? ORDER BY started_at'
    )
    .all(taskId);
  const evidenceRows = db
    .prepare(
      'SELECT * FROM assistant_citation_evidence WHERE task_id = ? ORDER BY created_at'
    )
    .all(taskId);
  const citationRows = db
    .prepare(
      'SELECT * FROM assistant_citations WHERE task_id = ? ORDER BY citation_index'
    )
    .all(taskId);
  return {
    task: {
      id: taskRow.id,
      workspaceId: taskRow.workspace_id,
      userId: taskRow.user_id,
      conversationId: taskRow.conversation_id ?? undefined,
      questionMessageId: taskRow.question_message_id ?? undefined,
      answerMessageId: taskRow.answer_message_id ?? undefined,
      query: taskRow.query,
      status: taskRow.status,
      startedAt: taskRow.started_at,
      completedAt: taskRow.completed_at ?? undefined,
      errorCode: taskRow.error_code ?? undefined,
      errorMessage: taskRow.error_message ?? undefined,
      completedEvidenceIds: JSON.parse(taskRow.completed_evidence_ids),
      partialAnswer: taskRow.partial_answer ?? undefined,
    },
    toolCalls: toolRows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      externalCallId: row.external_call_id,
      toolName: row.tool_name,
      status: row.status,
      startedAt: row.started_at,
      completedAt: row.completed_at ?? undefined,
      evidenceIds: JSON.parse(row.evidence_ids),
      resultHash: row.result_hash ?? undefined,
      errorCode: row.error_code ?? undefined,
      errorMessage: row.error_message ?? undefined,
    })),
    evidence: evidenceRows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      toolCallId: row.tool_call_id,
      externalToolCallId: undefined,
      workspaceId: row.workspace_id,
      documentId: row.document_id,
      rootId: row.root_id ?? undefined,
      revision: String(row.revision),
      contentHash: row.content_hash,
      permissionHash: row.permission_hash,
      blockId: row.block_id,
      startOffset: row.start_offset,
      endOffset: row.end_offset,
      quote: row.quote,
      sourceBlockText: row.source_block_text,
      locator: JSON.parse(row.locator),
      permissionSnapshot: JSON.parse(row.permission_snapshot),
      state: row.state,
      createdAt: row.created_at,
    })),
    citations: citationRows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      evidenceId: row.evidence_id,
      answerMessageId: row.answer_message_id ?? undefined,
      index: row.citation_index,
      tag: row.tag,
      createdAt: row.created_at,
    })),
  };
};

const mainBundle = loadTaskBundle(mainTaskId);
const mainIdentity = verifyTaskIdentityBundle({ ...mainBundle, answerText });
check(
  'main answer/citations/tool results share one task identity',
  mainIdentity.valid,
  mainIdentity.errors
);

// Failure phase: retrieval has already completed and evidence is persisted;
// answer generation then fails. The structured evidence must survive.
const failedTaskId = 'at-69088-failed-answer';
const failedToolCallId = 'tc-69088-failed-retrieve';
const failedEvidenceId = 'ce-69088-rev2-completed-before-failure';
const failedQuery = '定制商品是否支持退款？';
const failedSelection = selectCitationFragment({
  document: newDocument,
  query: failedQuery,
});
check(
  'failed task retrieval also produces a fragment',
  Boolean(failedSelection),
  failedSelection?.locator
);

const failedPermissionHash = sha256(
  json({ ...permissionSnapshot, checkedAt: '2026-12-07T01:01:00.200Z' })
);
const failedEvidence = {
  id: failedEvidenceId,
  taskId: failedTaskId,
  toolCallId: failedToolCallId,
  workspaceId,
  documentId,
  rootId,
  revision: String(newRevision),
  contentHash: newDocument.contentHash,
  permissionHash: failedPermissionHash,
  blockId: paragraphBlockId,
  startOffset: failedSelection.locator.startOffset,
  endOffset: failedSelection.locator.endOffset,
  quote: failedSelection.quote,
  sourceBlockText: newQuote,
  locator: failedSelection.locator,
  permissionSnapshot: {
    ...permissionSnapshot,
    permissionHash: failedPermissionHash,
    checkedAt: '2026-12-07T01:01:00.200Z',
  },
  state: 'completed',
  createdAt: '2026-12-07T01:01:00.800Z',
};

db.prepare(
  `INSERT INTO assistant_tasks
    (id, workspace_id, user_id, conversation_id, question_message_id, answer_message_id,
     query, status, started_at, completed_at, error_code, error_message,
     completed_evidence_ids, partial_answer)
   VALUES (?, ?, ?, 'ct-69088-refund-chat', 'ms-69088-failed-question', NULL,
     ?, 'running', '2026-12-07T01:01:00.000Z', NULL, NULL, NULL, '[]', NULL)`
).run(failedTaskId, workspaceId, reviewerUserId, failedQuery);
db.prepare(
  `INSERT INTO assistant_tool_calls
    (id, task_id, workspace_id, external_call_id, tool_name, status, started_at,
     completed_at, evidence_ids, result_hash, error_code, error_message)
   VALUES (?, ?, ?, 'call_69088_failed_retrieve', 'document.retrieve', 'completed',
     '2026-12-07T01:01:00.100Z', '2026-12-07T01:01:01.000Z', ?, ?, NULL, NULL)`
).run(
  failedToolCallId,
  failedTaskId,
  workspaceId,
  json([failedEvidenceId]),
  sha256(`failed-tool-${failedEvidenceId}`)
);
db.prepare(
  `INSERT INTO assistant_citation_evidence
    (id, task_id, tool_call_id, workspace_id, document_id, root_id, revision,
     content_hash, permission_hash, block_id, start_offset, end_offset, quote,
     source_block_text, locator, permission_snapshot, state, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
).run(
  failedEvidence.id,
  failedEvidence.taskId,
  failedEvidence.toolCallId,
  failedEvidence.workspaceId,
  failedEvidence.documentId,
  failedEvidence.rootId,
  newRevision,
  failedEvidence.contentHash,
  failedEvidence.permissionHash,
  failedEvidence.blockId,
  failedEvidence.startOffset,
  failedEvidence.endOffset,
  failedEvidence.quote,
  failedEvidence.sourceBlockText,
  json(failedEvidence.locator),
  json(failedEvidence.permissionSnapshot),
  failedEvidence.createdAt
);
db.prepare(
  `UPDATE assistant_tasks SET completed_evidence_ids = ? WHERE id = ?`
).run(json([failedEvidenceId]), failedTaskId);

event(
  'task-failure',
  '答案模型失败；标记任务 failed，但保留已完成检索证据与工具结果'
);
db.prepare(
  `UPDATE assistant_tasks
   SET status = 'failed', completed_at = ?, error_code = ?, error_message = ?, partial_answer = ?
   WHERE id = ?`
).run(
  '2026-12-07T01:01:03.000Z',
  'assistant_answer_generation_failed',
  'Deterministic verification harness simulates an unavailable answer model.',
  '关于定制商品，',
  failedTaskId
);

const failedBundle = loadTaskBundle(failedTaskId);
const failedIdentity = verifyTaskIdentityBundle(failedBundle);
check(
  'failed task retains completed evidence linked to same task',
  failedBundle.task.status === 'failed' &&
    failedBundle.evidence.length === 1 &&
    failedBundle.toolCalls.length === 1 &&
    failedBundle.toolCalls[0]?.status === 'completed' &&
    failedBundle.task.completedEvidenceIds.includes(failedEvidenceId) &&
    failedIdentity.valid,
  {
    identityErrors: failedIdentity.errors,
    evidenceIds: failedBundle.evidence.map((item) => item.id),
  }
);

// Revocation phase: workspace role update mirrors PATCH /users/:userId/role.
const authenticateWorkspace = (accountId) => {
  const user = db
    .prepare(
      `SELECT user_id, role, status FROM workspace_users
       WHERE account_id = ? AND workspace_id = ?`
    )
    .get(accountId, workspaceId);
  if (!user || user.status !== 'active' || user.role === 'none') {
    return { statusCode: 403, code: 'workspace_no_access', user: null };
  }
  return { statusCode: 200, code: 'ok', user };
};

const beforeRevocationAuth = authenticateWorkspace(reviewerAccountId);
check(
  'reviewer had workspace access before revocation',
  beforeRevocationAuth.statusCode === 200
);

event('permission-revocation', '管理员将 reviewer 降为 none 并移除工作区状态');
db.prepare(
  `UPDATE workspace_users SET role = 'none', status = 'removed'
   WHERE user_id = ? AND workspace_id = ?`
).run(reviewerUserId, workspaceId);

const afterRevocationAuth = authenticateWorkspace(reviewerAccountId);
check(
  'revoked reviewer is rejected by workspace authorization',
  afterRevocationAuth.statusCode === 403,
  afterRevocationAuth
);
const ownerAuth = authenticateWorkspace('ac-69088-owner');
check(
  'owner access is not affected by reviewer revocation',
  ownerAuth.statusCode === 200
);

const revokedAccess = {
  userId: reviewerUserId,
  workspaceId,
  workspaceRole: 'none',
  userStatus: 'removed',
  workspaceStatus: 'active',
};
const revokedResolutions = resolveAnswerCitations({
  answerText,
  evidenceById,
  currentAccess: revokedAccess,
  currentDocumentRevision: newRevision,
});
const revokedResolution = revokedResolutions[0];
check(
  'answer citation resolution denies revoked user',
  revokedResolution?.access.allowed === false &&
    revokedResolution?.access.code === 'workspace_removed' &&
    revokedResolution?.canExpandSource === false,
  revokedResolution?.access
);

const revokedPage = buildDocumentViewPage({
  currentDocument: newDocument,
  resolvedCitations: revokedResolutions,
});
const revokedPanel = revokedPage.citationPanels[0];
check(
  'document citation panel hides pinned quote after revocation',
  revokedPanel?.access.allowed === false &&
    revokedPanel?.canExpandSource === false &&
    revokedPanel?.quote === undefined &&
    revokedPanel?.sourceBlockText === undefined,
  revokedPanel
);

const revokedExpansion = expandCitationSource({
  evidence: mainEvidence,
  currentAccess: revokedAccess,
  pinnedDocument: oldDocument,
});
check(
  'revoked user cannot expand pinned original source',
  revokedExpansion.allowed === false &&
    revokedExpansion.code === 'workspace_removed' &&
    !('sourceBlockText' in revokedExpansion),
  revokedExpansion
);

const ownerExpansion = expandCitationSource({
  evidence: mainEvidence,
  currentAccess: {
    userId: ownerUserId,
    workspaceId,
    workspaceRole: 'owner',
    userStatus: 'active',
  },
  pinnedDocument: oldDocument,
});
check(
  'authorized owner can still expand retained evidence after revocation',
  ownerExpansion.allowed === true && ownerExpansion.quote === oldQuote
);

const report = {
  ranAt: new Date().toISOString(),
  flow: '助手检索引用与文档版本绑定',
  script: 'scripts/run-assistant-citation-binding-flow.mjs',
  database: dbPath,
  status: 'passed',
  scenario: {
    workspaceId,
    documentId,
    rootId,
    blockId: paragraphBlockId,
    reviewerUserId,
    ownerUserId,
    retrievalQuery,
    oldRevision,
    newRevision,
    oldQuote,
    newQuote,
    citationDeepLink,
  },
  sequence: events,
  mainTask: {
    taskId: mainTaskId,
    toolCallId: mainToolCallId,
    evidenceId: mainEvidenceId,
    citationId: mainCitationId,
    answerMessageId,
    answerText,
    citationTag,
    taskIdentityVerification: mainIdentity,
  },
  answerCitationAfterRevision: activeResolution
    ? {
        taskId: activeResolution.taskId,
        evidenceId: activeResolution.evidenceId,
        documentId: activeResolution.documentId,
        pinnedRevision: activeResolution.revision,
        currentRevision: activeResolution.currentRevision,
        revisionChanged: activeResolution.revisionChanged,
        access: activeResolution.access,
        canExpandSource: activeResolution.canExpandSource,
        quote: activeResolution.evidence?.quote,
      }
    : null,
  documentViewPage: {
    revision: documentViewPage.revision,
    currentContainsOldParagraph: documentViewPage.containsText(oldQuote),
    currentContainsNewParagraph: documentViewPage.containsText(newQuote),
    blocks: documentViewPage.blocks.map((block) => ({
      id: block.id,
      text: block.text,
    })),
    citationPanel: pagePanel,
  },
  pinnedSourceExpansion: pinnedExpansion,
  failedTask: {
    taskId: failedTaskId,
    toolCallId: failedToolCallId,
    evidenceId: failedEvidenceId,
    partialAnswer: failedBundle.task.partialAnswer,
    status: failedBundle.task.status,
    toolStatus: failedBundle.toolCalls[0]?.status,
    evidenceRetained: failedBundle.evidence.length === 1,
    identityVerification: failedIdentity,
  },
  revocation: {
    beforeWorkspaceAuth: beforeRevocationAuth,
    afterWorkspaceAuth: afterRevocationAuth,
    ownerAuth,
    citationResolution: revokedResolution?.access,
    documentPanel: revokedPanel,
    sourceExpansion: revokedExpansion,
    ownerSourceExpansionAllowed: ownerExpansion.allowed,
  },
  checks,
};

writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`\nFLOW_OK: ${checks.length} checks passed`);
console.log(`REPORT: ${reportPath}`);
db.close();
