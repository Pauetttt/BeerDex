ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "friend_invite_code" varchar(16);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "push_enabled" boolean DEFAULT true NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_admin" boolean DEFAULT false NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "users_friend_invite_code_unique" ON "users" ("friend_invite_code") WHERE "friend_invite_code" IS NOT NULL;

ALTER TABLE "user_beers" ADD COLUMN IF NOT EXISTS "tasting_notes" varchar(280);
ALTER TABLE "user_beers" ADD COLUMN IF NOT EXISTS "client_request_id" varchar(64);
CREATE UNIQUE INDEX IF NOT EXISTS "user_beers_user_client_req_unique" ON "user_beers" ("user_id", "client_request_id") WHERE "client_request_id" IS NOT NULL;

ALTER TABLE "tabernas" ADD COLUMN IF NOT EXISTS "invite_code" varchar(16);
CREATE UNIQUE INDEX IF NOT EXISTS "tabernas_invite_code_unique" ON "tabernas" ("invite_code") WHERE "invite_code" IS NOT NULL;

ALTER TABLE "beer_suggestions" ADD COLUMN IF NOT EXISTS "admin_notes" text;
ALTER TABLE "beer_suggestions" ADD COLUMN IF NOT EXISTS "reviewed_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "beer_suggestions" ADD COLUMN IF NOT EXISTS "reviewed_at" timestamp with time zone;
ALTER TABLE "beer_suggestions" ADD COLUMN IF NOT EXISTS "resolved_beer_id" integer REFERENCES "beers"("id") ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS "beer_extra_barcodes" (
  "barcode" varchar(14) PRIMARY KEY NOT NULL,
  "beer_id" integer NOT NULL REFERENCES "beers"("id") ON DELETE CASCADE,
  "is_pack" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "beer_extra_barcodes_beer_id_idx" ON "beer_extra_barcodes" ("beer_id");

CREATE TABLE IF NOT EXISTS "activity_events" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "taberna_id" uuid REFERENCES "tabernas"("id") ON DELETE CASCADE,
  "event_type" varchar(40) NOT NULL,
  "payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "activity_events_user_created_idx" ON "activity_events" ("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "activity_events_taberna_created_idx" ON "activity_events" ("taberna_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "activity_cheers" (
  "event_id" integer NOT NULL REFERENCES "activity_events"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "reaction" varchar(16) DEFAULT 'beer' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "activity_cheers_pk" PRIMARY KEY ("event_id", "user_id")
);

CREATE TABLE IF NOT EXISTS "taberna_messages" (
  "id" serial PRIMARY KEY NOT NULL,
  "taberna_id" uuid NOT NULL REFERENCES "tabernas"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "message" varchar(240) NOT NULL,
  "pinned" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "taberna_messages_taberna_created_idx" ON "taberna_messages" ("taberna_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "push_subscriptions" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "endpoint" text NOT NULL UNIQUE,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "user_agent" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "push_subscriptions_user_id_idx" ON "push_subscriptions" ("user_id");
