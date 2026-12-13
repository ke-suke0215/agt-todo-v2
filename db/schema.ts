import { userTable } from '@auth-schema';
import { sql } from 'void/db';
import { check, index, integer, sqliteTable, text, unique, uniqueIndex } from 'void/schema-d1';
import type { Ticket } from '../src/contracts';

export const conversations = sqliteTable('conversations', {
  id: text('id').primaryKey().notNull(),
  userId: text('user_id').notNull().references(() => userTable.id),
  updatedAt: text('updated_at').notNull(),
  title: text('title'),
}, (table) => [
  index('conversations_user_updated').on(table.userId, table.updatedAt, table.id),
]);

export const tickets = sqliteTable('tickets', {
  id: text('id').primaryKey().notNull(),
  createdByUserId: text('created_by_user_id').notNull().references(() => userTable.id),
  requestId: text('request_id').notNull(),
  sourceIndex: integer('source_index').notNull().default(0),
  revision: integer('revision').notNull().default(0),
  title: text('title').notNull(),
  details: text('details'),
  status: text('status').$type<Ticket['status']>().notNull().default('todo'),
  createdAt: text('created_at').notNull(),
}, (table) => [
  unique('tickets_creator_request_source').on(table.createdByUserId, table.requestId, table.sourceIndex),
  index('tickets_creator_created').on(table.createdByUserId, table.createdAt, table.id),
  check('tickets_title_nonempty', sql`length(trim(${table.title})) > 0`),
  check('tickets_status_valid', sql`${table.status} in ('backlog', 'todo', 'in_progress', 'in_review', 'done', 'canceled')`),
]);

export const chatRuns = sqliteTable('chat_runs', {
  userId: text('user_id').notNull().references(() => userTable.id),
  requestId: text('request_id').notNull(),
  conversationId: text('conversation_id').references(() => conversations.id),
  activeUntil: integer('active_until'),
}, (table) => [
  unique('chat_runs_user_request').on(table.userId, table.requestId),
  uniqueIndex('chat_runs_active_conversation').on(table.conversationId)
    .where(sql`${table.activeUntil} IS NOT NULL`),
  index('chat_runs_expiry').on(table.activeUntil),
]);

export const deleteApprovals = sqliteTable('delete_approvals', {
  id: text('id').primaryKey().notNull(),
  conversationId: text('conversation_id').notNull().references(() => conversations.id),
  ticketId: text('ticket_id').notNull(),
  originalRevision: integer('original_revision').notNull(),
  shownRevision: integer('shown_revision').notNull(),
  expiresAt: integer('expires_at').notNull(),
  state: text('state', { enum: ['pending', 'deleted', 'cancelled', 'missing'] }).notNull(),
}, (table) => [index('delete_approvals_conversation').on(table.conversationId)]);
