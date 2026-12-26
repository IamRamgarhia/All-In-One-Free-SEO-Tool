CREATE TABLE `ai_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`hash` text NOT NULL,
	`feature` text NOT NULL,
	`client_id` integer,
	`system` text NOT NULL,
	`user` text NOT NULL,
	`images` text,
	`max_tokens` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`answer` text,
	`answered_by` text,
	`created_at` integer NOT NULL,
	`claimed_at` integer,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ai_requests_status_idx` ON `ai_requests` (`status`,`created_at`);
--> statement-breakpoint
CREATE INDEX `ai_requests_hash_idx` ON `ai_requests` (`hash`);
