ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "accepted_legal_version" varchar(32);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "accepted_legal_at" timestamp with time zone;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_adult_confirmed" boolean DEFAULT false NOT NULL;

CREATE INDEX IF NOT EXISTS "user_beers_user_registered_idx"
  ON "user_beers" ("user_id", "registered_at" DESC, "id" DESC);
