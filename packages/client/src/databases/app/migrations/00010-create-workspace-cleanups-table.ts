import { Migration } from 'kysely';

/**
 * Recoverable cleanup ledger.
 *
 * Whenever a workspace is removed (locally or because the server deleted it),
 * a row is written BEFORE the local workspace directory is touched. A
 * background cleanup job then removes the on-disk database/search index/files
 * and deletes the ledger row. If the application is killed mid-cleanup, the
 * row survives and the same job reconciles it on the next launch, so orphaned
 * local indexes can neither come back to life nor keep occupying storage
 * quota.
 */
export const createWorkspaceCleanupsTable: Migration = {
  up: async (db) => {
    await db.schema
      .createTable('workspace_cleanups')
      .addColumn('id', 'text', (col) => col.primaryKey().notNull())
      .addColumn('account_id', 'text', (col) => col.notNull())
      .addColumn('workspace_id', 'text', (col) => col.notNull())
      .addColumn('user_id', 'text', (col) => col.notNull())
      // Snapshot of the on-disk location recorded at deletion time.
      .addColumn('workspace_path', 'text', (col) => col.notNull())
      .addColumn('database_path', 'text', (col) => col.notNull())
      .addColumn('search_index_path', 'text', (col) => col.notNull())
      .addColumn('status', 'text', (col) => col.notNull())
      .addColumn('attempts', 'integer', (col) => col.notNull().defaultTo(0))
      .addColumn('last_error', 'text')
      .addColumn('created_at', 'text', (col) => col.notNull())
      .addColumn('updated_at', 'text', (col) => col.notNull())
      .execute();
  },
  down: async (db) => {
    await db.schema.dropTable('workspace_cleanups').execute();
  },
};
