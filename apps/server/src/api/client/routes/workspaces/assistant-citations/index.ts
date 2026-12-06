import { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod/v4';

import {
  ApiErrorCode,
  apiErrorOutputSchema,
  assistantTaskBundleOutputSchema,
  citationResolutionOutputSchema,
  citationSourceOutputSchema,
} from '@colanode/core';
import {
  fetchAssistantTaskBundle,
  resolveAssistantCitation,
  resolveCitationSource,
  toCitationResolutionDto,
} from '@colanode/server/lib/ai/citation-evidence';

export const assistantCitationRoutes: FastifyPluginCallbackZod = (
  instance,
  _,
  done
) => {
  instance.route({
    method: 'GET',
    url: '/assistant/tasks/:taskId',
    schema: {
      params: z.object({
        taskId: z.string().min(1),
      }),
      response: {
        200: assistantTaskBundleOutputSchema,
        403: apiErrorOutputSchema,
        404: apiErrorOutputSchema,
      },
    },
    handler: async (request, reply) => {
      const { taskId } = request.params;
      const bundle = await fetchAssistantTaskBundle(
        taskId,
        request.workspace.id
      );

      if (!bundle) {
        return reply.code(404).send({
          code: ApiErrorCode.AssistantTaskNotFound,
          message: 'Assistant retrieval task was not found.',
        });
      }

      return bundle;
    },
  });

  instance.route({
    method: 'GET',
    url: '/assistant/citations/:citationId/resolve',
    schema: {
      params: z.object({
        citationId: z.string().min(1),
      }),
      response: {
        200: citationResolutionOutputSchema,
        403: apiErrorOutputSchema,
        404: apiErrorOutputSchema,
      },
    },
    handler: async (request, reply) => {
      const { citationId } = request.params;
      const result = await resolveAssistantCitation(
        request.workspace,
        citationId
      );

      if ('notFound' in result) {
        return reply.code(404).send({
          code: ApiErrorCode.CitationEvidenceNotFound,
          message: 'Citation evidence was not found.',
        });
      }

      return toCitationResolutionDto(result);
    },
  });

  instance.route({
    method: 'GET',
    url: '/assistant/citation-evidence/:evidenceId/source',
    schema: {
      params: z.object({
        evidenceId: z.string().min(1),
      }),
      response: {
        200: citationSourceOutputSchema,
        403: apiErrorOutputSchema,
        404: apiErrorOutputSchema,
      },
    },
    handler: async (request, reply) => {
      const { evidenceId } = request.params;
      const result = await resolveCitationSource(request.workspace, evidenceId);

      if ('notFound' in result) {
        return reply.code(404).send({
          code: ApiErrorCode.CitationEvidenceNotFound,
          message: 'Citation evidence was not found.',
        });
      }

      if (!result.expansion.allowed) {
        return reply.code(403).send({
          code: ApiErrorCode.CitationEvidenceAccessDenied,
          message: result.expansion.message,
        });
      }

      return result.expansion;
    },
  });

  done();
};
