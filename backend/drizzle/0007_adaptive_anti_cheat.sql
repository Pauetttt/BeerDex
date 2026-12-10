ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "anti_cheat_watch_until" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "last_scan_verified_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "recent_scan_window_count" integer DEFAULT 0 NOT NULL;
