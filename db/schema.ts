import { userTable } from '@auth-schema';
import { sql } from 'void/db';
import { check, index, sqliteTable, text, unique } from 'void/schema-d1';
import type { Ticket } from '../src/contracts';

export const conversations = sqliteTable('conversations', {
  id: text('id').primaryKey().notNull(),
  userId: text('user_id').notNull().references(() => userTable.id),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  index('conversations_user_updated').on(table.userId, table.updatedAt, table.id),
]);

export const tickets = sqliteTable('tickets', {
  id: text('id').primaryKey().notNull(),
  createdByUserId: text('created_by_user_id').notNull().references(() => userTable.id),
  requestId: text('request_id').notNull(),
  title: text('title').notNull(),
  details: text('details'),
  status: text('status').$type<Ticket['status']>().notNull().default('todo'),
  createdAt: text('created_at').notNull(),
}, (table) => [
  unique('tickets_creator_request').on(table.createdByUserId, table.requestId),
  index('tickets_creator_created').on(table.createdByUserId, table.createdAt, table.id),
  check('tickets_title_nonempty', sql`length(trim(${table.title})) > 0`),
  check('tickets_status_valid', sql`${table.status} in ('backlog', 'todo', 'in_progress', 'in_review', 'done', 'canceled')`),
]);
