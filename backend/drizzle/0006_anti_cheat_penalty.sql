ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "anti_cheat_consecutive_fails" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "anti_cheat_blocked_until" timestamp with time zone;
