import { beforeEach, describe, expect, it } from 'vitest';

import { WorkspaceCleanupStatus } from '@colanode/client/databases/app';
import { WorkspaceCleanupService } from '@colanode/client/services/workspaces/workspace-cleanup-service';
import { WebPathService } from '@colanode/web/services/path-service';

type LedgerRow = {
  id: string;
  account_id: string;
  workspace_id: string;
  user_id: string;
  workspace_path: string;
  database_path: string;
  search_index_path: string;
  status: WorkspaceCleanupStatus;
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

// Minimal in-memory stand-in that mirrors the Kysely query builder chain
// used by WorkspaceCleanupService.
class FakeCleanupTable {
  private rows = new Map<string, LedgerRow>();

  private where(
    col: string,
    op: string,
    value: unknown
  ): (row: LedgerRow) => boolean {
    return (row) => {
      const cell = row[col as keyof LedgerRow];
      switch (op) {
        case '=':
          return cell === value;
        case '!=':
          return cell !== value;
        default:
          throw new Error(`unsupported operator ${op}`);
      }
    };
  }

  insertInto(table: string) {
    expect(table).toBe('workspace_cleanups');
    return {
      values: (row: LedgerRow) => ({
        onConflict: () => ({
          columns: () => ({
            doUpdateSet: (patch: Partial<LedgerRow>) => ({
              execute: async () => {
                const existing = this.rows.get(row.id);
                this.rows.set(
                  row.id,
                  existing ? { ...existing, ...patch } : row
                );
              },
            }),
          }),
        }),
        execute: async () => {
          this.rows.set(row.id, row);
        },
      }),
    };
  }

  selectFrom(table: string) {
    expect(table).toBe('workspace_cleanups');
    return {
      selectAll: () => ({
        where: (col: string, op: string, value: unknown) => ({
          execute: async () => {
            const predicate = this.where(col, op, value);
            return [...this.rows.values()].filter(predicate);
          },
          executeTakeFirst: async () => {
            const predicate = this.where(col, op, value);
            return [...this.rows.values()].filter(predicate)[0];
          },
        }),
        executeTakeFirst: async () => [...this.rows.values()][0],
      }),
    };
  }

  updateTable(table: string) {
    expect(table).toBe('workspace_cleanups');
    return {
      set: (patch: Partial<LedgerRow>) => ({
        where: (col: string, op: string, value: unknown) => ({
          execute: async () => {
            const predicate = this.where(col, op, value);
            for (const [id, row] of this.rows) {
              if (predicate(row)) this.rows.set(id, { ...row, ...patch });
            }
          },
        }),
      }),
    };
  }

  deleteFrom(table: string) {
    expect(table).toBe('workspace_cleanups');
    return {
      where: (col: string, op: string, value: unknown) => ({
        execute: async () => {
          const predicate = this.where(col, op, value);
          for (const [id, row] of [...this.rows]) {
            if (predicate(row)) this.rows.delete(id);
          }
        },
      }),
    };
  }

  get size(): number {
    return this.rows.size;
  }

  get(id: string): LedgerRow | undefined {
    return this.rows.get(id);
  }
}

class FakeFileSystem {
  public deleted: string[] = [];
  public existing = new Set<string>();

  async delete(path: string): Promise<void> {
    this.deleted.push(path);
    this.existing.delete(path);
  }

  async exists(path: string): Promise<boolean> {
    return this.existing.has(path);
  }
}

class FakeKysely {
  public deleted: string[] = [];
  async delete(path: string): Promise<void> {
    this.deleted.push(path);
  }
}

function createApp() {
  const table = new FakeCleanupTable();
  const fs = new FakeFileSystem();
  const kysely = new FakeKysely();
  const path = new WebPathService();

  const app = {
    database: table,
    fs,
    kysely,
    path,
    getWorkspace: () => null,
  };

  return { app, table, fs, kysely };
}

describe('services/workspace-cleanup-service', () => {
  const target = {
    accountId: 'acct-1',
    workspaceId: 'ws-1',
    userId: 'user-1',
  };

  let harness: ReturnType<typeof createApp>;
  let service: WorkspaceCleanupService;

  beforeEach(() => {
    harness = createApp();
    service = new WorkspaceCleanupService(
      harness.app as unknown as ConstructorParameters<
        typeof WorkspaceCleanupService
      >[0]
    );
  });

  it('records tenant scoped paths when enqueueing a cleanup', async () => {
    await service.enqueue(target);

    const row = harness.table.get('acct-1:ws-1');
    expect(row).toBeDefined();
    expect(row?.status).toBe(WorkspaceCleanupStatus.Pending);
    expect(row?.workspace_path).toBe('workspaces/acct-1/ws-1');
    expect(row?.database_path).toBe('workspaces/acct-1/ws-1/workspace.db');
    expect(row?.search_index_path).toBe('workspaces/acct-1/ws-1/search');
  });

  it('reclaims the database and tenant directory and removes the ledger row', async () => {
    await service.enqueue(target);
    await service.cleanupEntry('acct-1:ws-1');

    expect(harness.kysely.deleted).toContain(
      'workspaces/acct-1/ws-1/workspace.db'
    );
    expect(harness.fs.deleted).toContain('workspaces/acct-1/ws-1');
    expect(harness.table.size).toBe(0);
  });

  it('keeps the ledger row and marks failure when file deletion throws', async () => {
    await service.enqueue(target);

    harness.fs.delete = async () => {
      throw new Error('disk locked');
    };

    await service.cleanupEntry('acct-1:ws-1');

    const row = harness.table.get('acct-1:ws-1');
    expect(row?.status).toBe(WorkspaceCleanupStatus.Failed);
    expect(row?.attempts).toBe(1);
    expect(row?.last_error).toBe('disk locked');
  });

  it('reconcile retries a previously failed entry until it is removed', async () => {
    await service.enqueue(target);
    harness.fs.delete = async () => {
      throw new Error('transient');
    };
    await service.cleanupEntry('acct-1:ws-1');
    expect(harness.table.size).toBe(1);

    // File system recovers; the next reconciliation must finish the job.
    harness.fs.delete = async (path: string) => {
      harness.fs.deleted.push(path);
    };
    await service.reconcile();

    expect(harness.table.size).toBe(0);
    expect(harness.fs.deleted).toContain('workspaces/acct-1/ws-1');
  });

  it('is idempotent when the on-disk data is already gone', async () => {
    await service.enqueue(target);
    await service.cleanupEntry('acct-1:ws-1');
    // Running again on a missing ledger entry is a safe no-op.
    await expect(service.cleanupEntry('acct-1:ws-1')).resolves.toBeUndefined();
  });
});
