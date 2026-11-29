ALTER TABLE "vertical_drama_series"
  ADD COLUMN IF NOT EXISTS "autoReviewFacebookPageId" integer
  REFERENCES "social_pages" ("id") ON DELETE SET NULL;
