-- void:allow-destructive
-- Replace the original unique index only. Existing tickets keep source_index 0.
CREATE TABLE `chat_runs` (
	`user_id` text NOT NULL,
	`request_id` text NOT NULL,
	`conversation_id` text,
	`active_until` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chat_runs_active_conversation` ON `chat_runs` (`conversation_id`) WHERE "chat_runs"."active_until" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `chat_runs_expiry` ON `chat_runs` (`active_until`);--> statement-breakpoint
CREATE UNIQUE INDEX `chat_runs_user_request` ON `chat_runs` (`user_id`,`request_id`);--> statement-breakpoint
CREATE TABLE `delete_approvals` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`ticket_id` text NOT NULL,
	`original_revision` integer NOT NULL,
	`shown_revision` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`state` text NOT NULL,
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `delete_approvals_conversation` ON `delete_approvals` (`conversation_id`);--> statement-breakpoint
ALTER TABLE `tickets` ADD `source_index` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `tickets` ADD `revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `tickets_creator_request_source` ON `tickets` (`created_by_user_id`,`request_id`,`source_index`);--> statement-breakpoint
DROP INDEX `tickets_creator_request`;--> statement-breakpoint
ALTER TABLE `conversations` ADD `title` text;
