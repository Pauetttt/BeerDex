ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_verificada" boolean DEFAULT false NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "verification_deadline" timestamp with time zone;

UPDATE "users"
SET "verification_deadline" = NOW() + INTERVAL '1 month'
WHERE "is_verificada" = false AND "verification_deadline" IS NULL;

CREATE TABLE IF NOT EXISTS "email_verification_codes" (
  "id" uuid PRIMARY KEY NOT NULL,
  "purpose" varchar(24) NOT NULL,
  "user_id" uuid REFERENCES "users"("id") ON DELETE CASCADE,
  "email" varchar(255) NOT NULL,
  "code_hash" text NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "email_verif_codes_email_purpose_idx"
  ON "email_verification_codes" ("email", "purpose", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "email_verif_codes_user_purpose_idx"
  ON "email_verification_codes" ("user_id", "purpose", "created_at" DESC);
