import { z } from 'zod/v4';

export const assistantTaskStatusSchema = z.enum([
  'running',
  'succeeded',
  'failed',
  'partial',
]);
export type AssistantTaskStatusOutput = z.infer<
  typeof assistantTaskStatusSchema
>;

export const assistantToolStatusSchema = z.enum([
  'running',
  'completed',
  'failed',
]);

export const citationFragmentLocatorSchema = z.object({
  blockId: z.string(),
  startOffset: z.number().int().nonnegative(),
  endOffset: z.number().int().nonnegative(),
  matchStrategy: z.enum(['exact-quote', 'query-score']),
});

export const citationPermissionSnapshotSchema = z.object({
  userId: z.string(),
  accountId: z.string().optional(),
  workspaceId: z.string(),
  workspaceRole: z.string(),
  userStatus: z.string(),
  workspaceStatus: z.union([z.string(), z.number()]).optional(),
  nodeRole: z.string().nullable().optional(),
  collaborationActive: z.boolean().optional(),
  permissionHash: z.string(),
  checkedAt: z.string(),
  decision: z.literal('allowed'),
});

export const citationEvidenceOutputSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  toolCallId: z.string(),
  externalToolCallId: z.string().optional(),
  workspaceId: z.string(),
  documentId: z.string(),
  rootId: z.string().optional(),
  revision: z.string(),
  contentHash: z.string(),
  permissionHash: z.string(),
  blockId: z.string(),
  startOffset: z.number().int().nonnegative(),
  endOffset: z.number().int().nonnegative(),
  quote: z.string(),
  sourceBlockText: z.string(),
  locator: citationFragmentLocatorSchema,
  permissionSnapshot: citationPermissionSnapshotSchema,
  state: z.enum(['completed', 'retained']),
  createdAt: z.string(),
});
export type CitationEvidenceOutput = z.infer<
  typeof citationEvidenceOutputSchema
>;

export const assistantToolCallOutputSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  externalCallId: z.string(),
  toolName: z.string(),
  status: assistantToolStatusSchema,
  startedAt: z.string(),
  completedAt: z.string().optional(),
  evidenceIds: z.array(z.string()),
  resultHash: z.string().optional(),
  errorCode: z.string().optional(),
  errorMessage: z.string().optional(),
});

export const assistantCitationOutputSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  evidenceId: z.string(),
  answerMessageId: z.string().optional(),
  index: z.number().int().nonnegative(),
  tag: z.string(),
  createdAt: z.string(),
});

export const assistantTaskOutputSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  userId: z.string(),
  conversationId: z.string().optional(),
  questionMessageId: z.string().optional(),
  answerMessageId: z.string().optional(),
  query: z.string(),
  status: assistantTaskStatusSchema,
  startedAt: z.string(),
  completedAt: z.string().nullable().optional(),
  errorCode: z.string().nullable().optional(),
  errorMessage: z.string().nullable().optional(),
  completedEvidenceIds: z.array(z.string()),
  partialAnswer: z.string().nullable().optional(),
});

export const assistantTaskBundleOutputSchema = z.object({
  task: assistantTaskOutputSchema,
  toolCalls: z.array(assistantToolCallOutputSchema),
  evidence: z.array(citationEvidenceOutputSchema),
  citations: z.array(assistantCitationOutputSchema),
});
export type AssistantTaskBundleOutput = z.infer<
  typeof assistantTaskBundleOutputSchema
>;

export const citationAccessAllowedSchema = z.object({
  allowed: z.literal(true),
  code: z.literal('allowed'),
  reason: z.literal('active_workspace_access'),
  role: z.string(),
});

export const citationAccessDeniedSchema = z.object({
  allowed: z.literal(false),
  code: z.enum([
    'workspace_mismatch',
    'workspace_removed',
    'workspace_role_none',
    'workspace_inactive',
    'node_collaboration_revoked',
    'evidence_not_found',
    'task_not_found',
  ]),
  message: z.string(),
});
export const citationAccessVerdictSchema = z.union([
  citationAccessAllowedSchema,
  citationAccessDeniedSchema,
]);

export const citationSourceAllowedSchema = z.object({
  allowed: z.literal(true),
  evidenceId: z.string(),
  taskId: z.string(),
  documentId: z.string(),
  revision: z.string(),
  contentHash: z.string(),
  locator: citationFragmentLocatorSchema,
  quote: z.string(),
  sourceBlockText: z.string(),
  pinnedDocumentAvailable: z.boolean(),
  access: citationAccessAllowedSchema,
});

export const citationSourceDeniedSchema = z.object({
  allowed: z.literal(false),
  evidenceId: z.string().optional(),
  taskId: z.string().optional(),
  code: citationAccessDeniedSchema.shape.code,
  message: z.string(),
});

export const citationSourceOutputSchema = z.union([
  citationSourceAllowedSchema,
  citationSourceDeniedSchema,
]);
export type CitationSourceOutput = z.infer<typeof citationSourceOutputSchema>;

export const citationResolutionOutputSchema = z.object({
  taskId: z.string(),
  evidenceId: z.string(),
  toolCallId: z.string(),
  documentId: z.string(),
  revision: z.string(),
  blockId: z.string(),
  startOffset: z.number().int().nonnegative(),
  endOffset: z.number().int().nonnegative(),
  contentHash: z.string(),
  permissionHash: z.string(),
  label: z.string(),
  access: citationAccessVerdictSchema,
  canExpandSource: z.boolean(),
  currentRevision: z.string().optional(),
  revisionChanged: z.boolean(),
  quote: z.string().optional(),
  sourceBlockText: z.string().optional(),
});
