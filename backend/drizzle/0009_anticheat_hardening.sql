ALTER TABLE "user_beers" ADD COLUMN IF NOT EXISTS "photo_sha256" varchar(64);
CREATE UNIQUE INDEX IF NOT EXISTS "user_beers_user_photo_sha256_unique"
  ON "user_beers" ("user_id", "photo_sha256")
  WHERE "photo_sha256" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "scan_verification_tokens" (
  "jti" uuid PRIMARY KEY NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "purpose" varchar(24) NOT NULL,
  "barcode" varchar(20) NOT NULL,
  "allowed_brand_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "allowed_beer_id" integer,
  "frame_sha256" varchar(64),
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "scan_tokens_user_created_idx"
  ON "scan_verification_tokens" ("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "scan_tokens_user_frame_idx"
  ON "scan_verification_tokens" ("user_id", "frame_sha256")
  WHERE "frame_sha256" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "rate_limit_events" (
  "id" serial PRIMARY KEY NOT NULL,
  "scope" varchar(40) NOT NULL,
  "subject_key" varchar(128) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "rate_limit_events_scope_subject_idx"
  ON "rate_limit_events" ("scope", "subject_key", "created_at" DESC);
