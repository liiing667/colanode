import {
  JobConcurrencyConfig,
  JobHandler,
  JobOutput,
} from '@colanode/client/jobs';
import { AppService } from '@colanode/client/services/app-service';

export type WorkspaceCleanupsReconcileInput = {
  type: 'workspace.cleanups.reconcile';
};

declare module '@colanode/client/jobs' {
  interface JobMap {
    'workspace.cleanups.reconcile': {
      input: WorkspaceCleanupsReconcileInput;
    };
  }
}

/**
 * Safety net that drains the recoverable workspace cleanup ledger. The same
 * reconciliation also runs during application startup; this scheduled job
 * covers entries whose on-disk deletion kept failing (e.g. transient file
 * system errors) so storage is eventually reclaimed without a restart.
 */
export class WorkspaceCleanupsReconcileJobHandler implements JobHandler<WorkspaceCleanupsReconcileInput> {
  private readonly app: AppService;

  constructor(app: AppService) {
    this.app = app;
  }

  public readonly concurrency: JobConcurrencyConfig<WorkspaceCleanupsReconcileInput> =
    {
      limit: 1,
      key: () => 'workspace.cleanups.reconcile',
    };

  public async handleJob(): Promise<JobOutput> {
    await this.app.cleanups.reconcile();
    return {
      type: 'success',
    };
  }
}
