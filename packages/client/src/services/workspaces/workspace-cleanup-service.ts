import {
  InsertWorkspaceCleanup,
  WorkspaceCleanupStatus,
} from '@colanode/client/databases/app';
import { createDebugger } from '@colanode/core';

import { AppService } from '@colanode/client/services/app-service';

const debug = createDebugger('desktop:service:workspace-cleanup');

export type WorkspaceCleanupTarget = {
  accountId: string;
  workspaceId: string;
  userId: string;
};

/**
 * Owns the recoverable cleanup ledger for removed workspaces.
 *
 * Local workspace data (SQLite cache, offline search index and downloaded
 * files) lives under an account/workspace scoped directory. Deleting that data
 * is a multi-step, best-effort operation that can be interrupted at any moment
 * (app kill, crash, OS pressure). Every deletion is therefore recorded in the
 * app database first. The cleanup job reconciles pending rows, both immediately
 * and on every application start, guaranteeing that orphaned data is eventually
 * reclaimed without ever being re-opened as a live workspace.
 */
export class WorkspaceCleanupService {
  private readonly app: AppService;

  constructor(app: AppService) {
    this.app = app;
  }

  private buildLedger(target: WorkspaceCleanupTarget): InsertWorkspaceCleanup {
    const now = new Date().toISOString();
    const { accountId, workspaceId, userId } = target;

    return {
      id: `${accountId}:${workspaceId}`,
      account_id: accountId,
      workspace_id: workspaceId,
      user_id: userId,
      workspace_path: this.app.path.workspace(accountId, workspaceId),
      database_path: this.app.path.workspaceDatabase(accountId, workspaceId),
      search_index_path: this.app.path.workspaceSearchIndex(
        accountId,
        workspaceId
      ),
      status: WorkspaceCleanupStatus.Pending,
      attempts: 0,
      last_error: null,
      created_at: now,
      updated_at: now,
    };
  }

  /**
   * Record that a workspace's local data must be removed. The row is upserted
   * so that repeated deletion notifications never create duplicate ledger
   * entries or duplicate work.
   */
  public async enqueue(target: WorkspaceCleanupTarget): Promise<void> {
    const ledger = this.buildLedger(target);

    await this.app.database
      .insertInto('workspace_cleanups')
      .values(ledger)
      .onConflict((oc) =>
        oc.columns(['id']).doUpdateSet({
          // Reset back to pending so an interrupted cleanup is retried.
          status: WorkspaceCleanupStatus.Pending,
          workspace_path: ledger.workspace_path,
          database_path: ledger.database_path,
          search_index_path: ledger.search_index_path,
          updated_at: ledger.updated_at,
        })
      )
      .execute();

    debug(
      `Enqueued local cleanup for workspace ${target.workspaceId} ` +
        `of account ${target.accountId}`
    );
  }

  /**
   * Reconcile every pending/failed ledger entry. Safe to run repeatedly: paths
   * that no longer exist are treated as already cleaned.
   */
  public async reconcile(): Promise<void> {
    const pending = await this.app.database
      .selectFrom('workspace_cleanups')
      .selectAll()
      .where('status', '!=', WorkspaceCleanupStatus.Completed)
      .execute();

    for (const entry of pending) {
      await this.cleanupEntry(entry.id);
    }
  }

  public async cleanupEntry(id: string): Promise<void> {
    const entry = await this.app.database
      .selectFrom('workspace_cleanups')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();

    if (!entry) {
      return;
    }

    try {
      // Make sure no live service still holds the SQLite file open.
      const live = this.app.getWorkspace(entry.user_id);
      if (live) {
        live.destroy();
      }

      // Remove the database file first, then the whole tenant directory
      // (which also contains the search index and downloaded files). Each
      // deletion is idempotent and a no-op when the path is already gone.
      await this.app.kysely.delete(entry.database_path);
      await this.app.fs.delete(entry.workspace_path);

      await this.app.database
        .deleteFrom('workspace_cleanups')
        .where('id', '=', entry.id)
        .execute();

      debug(
        `Reclaimed local data for workspace ${entry.workspace_id} ` +
          `of account ${entry.account_id}`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      debug(
        `Failed to reclaim local data for workspace ` +
          `${entry.workspace_id}: ${message}`
      );

      await this.app.database
        .updateTable('workspace_cleanups')
        .set({
          status: WorkspaceCleanupStatus.Failed,
          attempts: entry.attempts + 1,
          last_error: message,
          updated_at: new Date().toISOString(),
        })
        .where('id', '=', entry.id)
        .execute();
    }
  }
}
