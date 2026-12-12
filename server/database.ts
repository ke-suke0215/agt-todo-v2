import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ticketSchema, type Ticket, type ticketInput } from '../src/contracts';
import type { z } from 'zod';

export function openDatabase(localLogin: boolean) {
  const filename = resolve(
    process.env.TICKET_DB_PATH || (localLogin ? '.data/local.sqlite' : '.data/app.sqlite'),
  );
  mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
  return db;
}

export function ticketStore(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY NOT NULL,
      created_by_user_id TEXT NOT NULL REFERENCES user(id),
      request_id TEXT NOT NULL,
      title TEXT NOT NULL CHECK (length(trim(title)) > 0),
      details TEXT,
      status TEXT NOT NULL DEFAULT 'todo'
        CHECK (status IN ('backlog', 'todo', 'in_progress', 'in_review', 'done', 'canceled')),
      created_at TEXT NOT NULL,
      UNIQUE (created_by_user_id, request_id)
    );
    CREATE INDEX IF NOT EXISTS tickets_creator_created
      ON tickets (created_by_user_id, created_at DESC, id DESC);
  `);

  const columns = 'id, title, details, status, created_at AS createdAt';
  const list = db.prepare(`
    SELECT ${columns} FROM tickets
    WHERE created_by_user_id = ? ORDER BY created_at DESC, id DESC
  `);
  const byRequest = db.prepare(`
    SELECT ${columns} FROM tickets WHERE created_by_user_id = ? AND request_id = ?
  `);
  const insert = db.prepare(`
    INSERT INTO tickets (id, created_by_user_id, request_id, title, details, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (created_by_user_id, request_id) DO NOTHING
  `);

  function findByRequest(userId: string, requestId: string) {
    const row = byRequest.get(userId, requestId);
    return row ? ticketSchema.parse(row) : null;
  }

  return {
    list: (userId: string) => ticketSchema.array().parse(list.all(userId)),
    findByRequest,
    create(userId: string, requestId: string, input: z.infer<typeof ticketInput>, status: Ticket['status'] = 'todo') {
      insert.run(
        crypto.randomUUID(), userId, requestId, input.title, input.details || null,
        status, new Date().toISOString(),
      );
      return ticketSchema.parse(byRequest.get(userId, requestId));
    },
  };
}
