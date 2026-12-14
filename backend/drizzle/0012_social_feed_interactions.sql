CREATE TABLE IF NOT EXISTS "user_beer_likes" (
  "user_beer_id" uuid NOT NULL REFERENCES "user_beers"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "user_beer_likes_pk" PRIMARY KEY ("user_beer_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "user_beer_likes_user_id_idx"
  ON "user_beer_likes" ("user_id");

CREATE TABLE IF NOT EXISTS "user_beer_comments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_beer_id" uuid NOT NULL REFERENCES "user_beers"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" varchar(280) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "user_beer_comments_body_check" CHECK (length(btrim("body")) >= 1 AND length("body") <= 280)
);

CREATE INDEX IF NOT EXISTS "user_beer_comments_post_created_idx"
  ON "user_beer_comments" ("user_beer_id", "created_at" ASC, "id" ASC);

CREATE INDEX IF NOT EXISTS "user_beer_comments_user_id_idx"
  ON "user_beer_comments" ("user_id");

CREATE INDEX IF NOT EXISTS "user_beers_registered_id_idx"
  ON "user_beers" ("registered_at" DESC, "id" DESC);
