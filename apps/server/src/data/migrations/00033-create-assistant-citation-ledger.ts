import { Migration, sql } from 'kysely';

export const createAssistantCitationLedgerMigration: Migration = {
  up: async (db) => {
    await db.schema
      .createTable('assistant_tasks')
      .addColumn('id', 'varchar(30)', (col) => col.notNull().primaryKey())
      .addColumn('workspace_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('user_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('conversation_id', 'varchar(30)')
      .addColumn('question_message_id', 'varchar(30)')
      .addColumn('answer_message_id', 'varchar(30)')
      .addColumn('query', 'text', (col) => col.notNull())
      .addColumn('status', 'varchar(20)', (col) => col.notNull())
      .addColumn('started_at', 'timestamptz', (col) => col.notNull())
      .addColumn('completed_at', 'timestamptz')
      .addColumn('error_code', 'varchar(100)')
      .addColumn('error_message', 'text')
      .addColumn('completed_evidence_ids', 'jsonb', (col) =>
        col.notNull().defaultTo(sql`'[]'::jsonb`)
      )
      .addColumn('partial_answer', 'text')
      .addColumn('created_at', 'timestamptz', (col) =>
        col.notNull().defaultTo(sql`now()`)
      )
      .execute();

    await db.schema
      .createIndex('assistant_tasks_workspace_started_idx')
      .on('assistant_tasks')
      .columns(['workspace_id', 'started_at'])
      .execute();

    await db.schema
      .createTable('assistant_tool_calls')
      .addColumn('id', 'varchar(30)', (col) => col.notNull().primaryKey())
      .addColumn('task_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('workspace_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('external_call_id', 'varchar(120)', (col) => col.notNull())
      .addColumn('tool_name', 'varchar(100)', (col) => col.notNull())
      .addColumn('status', 'varchar(20)', (col) => col.notNull())
      .addColumn('started_at', 'timestamptz', (col) => col.notNull())
      .addColumn('completed_at', 'timestamptz')
      .addColumn('evidence_ids', 'jsonb', (col) =>
        col.notNull().defaultTo(sql`'[]'::jsonb`)
      )
      .addColumn('result_hash', 'varchar(64)')
      .addColumn('error_code', 'varchar(100)')
      .addColumn('error_message', 'text')
      .addColumn('created_at', 'timestamptz', (col) =>
        col.notNull().defaultTo(sql`now()`)
      )
      .execute();

    await db.schema
      .createIndex('assistant_tool_calls_task_idx')
      .on('assistant_tool_calls')
      .column('task_id')
      .execute();

    await db.schema
      .createTable('assistant_citation_evidence')
      .addColumn('id', 'varchar(30)', (col) => col.notNull().primaryKey())
      .addColumn('task_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('tool_call_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('workspace_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('document_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('root_id', 'varchar(30)')
      .addColumn('revision', 'bigint', (col) => col.notNull())
      .addColumn('content_hash', 'varchar(64)', (col) => col.notNull())
      .addColumn('permission_hash', 'varchar(64)', (col) => col.notNull())
      .addColumn('block_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('start_offset', 'integer', (col) => col.notNull())
      .addColumn('end_offset', 'integer', (col) => col.notNull())
      .addColumn('quote', 'text', (col) => col.notNull())
      .addColumn('source_block_text', 'text', (col) => col.notNull())
      .addColumn('locator', 'jsonb', (col) => col.notNull())
      .addColumn('permission_snapshot', 'jsonb', (col) => col.notNull())
      .addColumn('state', 'varchar(20)', (col) =>
        col.notNull().defaultTo('completed')
      )
      .addColumn('created_at', 'timestamptz', (col) =>
        col.notNull().defaultTo(sql`now()`)
      )
      .execute();

    await db.schema
      .createIndex('assistant_citation_evidence_task_idx')
      .on('assistant_citation_evidence')
      .column('task_id')
      .execute();
    await db.schema
      .createIndex('assistant_citation_evidence_document_revision_idx')
      .on('assistant_citation_evidence')
      .columns(['document_id', 'revision'])
      .execute();
    await db.schema
      .createIndex('assistant_citation_evidence_workspace_idx')
      .on('assistant_citation_evidence')
      .column('workspace_id')
      .execute();

    await db.schema
      .createTable('assistant_citations')
      .addColumn('id', 'varchar(30)', (col) => col.notNull().primaryKey())
      .addColumn('task_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('evidence_id', 'varchar(30)', (col) => col.notNull())
      .addColumn('answer_message_id', 'varchar(30)')
      .addColumn('citation_index', 'integer', (col) => col.notNull())
      .addColumn('tag', 'text', (col) => col.notNull())
      .addColumn('created_at', 'timestamptz', (col) =>
        col.notNull().defaultTo(sql`now()`)
      )
      .execute();

    await db.schema
      .createIndex('assistant_citations_task_idx')
      .on('assistant_citations')
      .column('task_id')
      .execute();
    await db.schema
      .createIndex('assistant_citations_evidence_idx')
      .on('assistant_citations')
      .column('evidence_id')
      .execute();
  },

  down: async (db) => {
    await db.schema.dropTable('assistant_citations').execute();
    await db.schema.dropTable('assistant_citation_evidence').execute();
    await db.schema.dropTable('assistant_tool_calls').execute();
    await db.schema.dropTable('assistant_tasks').execute();
  },
};
