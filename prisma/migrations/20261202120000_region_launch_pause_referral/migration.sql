-- Panelfeedback (akkoord PO 2026-12-02, zie founder/offer.md en docs/Technical_Debt.md
-- "Lancering, pauze & groepslink"):
--   1. Regio-lancering: een regio kan in pre-launch staan. Duo's schrijven zich in,
--      de teller loopt, en de regio opent bij de drempel of uiterlijk op de datum.
--      "Open" is afgeleid: launched_at IS NOT NULL.
--   2. Pauzestand: een duo kan zichzelf tijdelijk pauzeren (paused_until in de
--      toekomst = gepauzeerd; afgeleid, geen boolean).
--   3. Groepslink: persoonlijke uitnodigingscode per speler + wie wie binnenbracht.
--   Founding Duo is afgeleid (eerste N duo's van een regio), geen kolom.

-- 1. Regio-lancering. Bestaande regio's blijven open (launched_at = created_at);
--    nieuwe regio's zijn standaard open, de admin zet ze desgewenst in pre-launch.
ALTER TABLE "region"
  ADD COLUMN "launch_threshold" INTEGER,
  ADD COLUMN "launch_deadline" TIMESTAMP(3),
  ADD COLUMN "launched_at" TIMESTAMP(3);

UPDATE "region" SET "launched_at" = "created_at" WHERE "launched_at" IS NULL;

ALTER TABLE "region" ALTER COLUMN "launched_at" SET DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "region"
  ADD CONSTRAINT "chk_region_launch_threshold_positive"
  CHECK ("launch_threshold" IS NULL OR "launch_threshold" > 0);

-- Een regio in pre-launch moet een manier hebben om open te gaan.
ALTER TABLE "region"
  ADD CONSTRAINT "chk_region_prelaunch_has_trigger"
  CHECK ("launched_at" IS NOT NULL OR "launch_threshold" IS NOT NULL OR "launch_deadline" IS NOT NULL);

-- 2. Pauzestand.
ALTER TABLE "duo" ADD COLUMN "paused_until" TIMESTAMP(3);

-- 3. Groepslink.
ALTER TABLE "app_user"
  ADD COLUMN "referral_code" VARCHAR(16),
  ADD COLUMN "referred_by_user_id" UUID;

CREATE UNIQUE INDEX "app_user_referral_code_key" ON "app_user"("referral_code");
CREATE INDEX "idx_app_user_referred_by" ON "app_user"("referred_by_user_id");

ALTER TABLE "app_user"
  ADD CONSTRAINT "app_user_referred_by_user_id_fkey"
  FOREIGN KEY ("referred_by_user_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "app_user"
  ADD CONSTRAINT "chk_app_user_not_self_referred"
  CHECK ("referred_by_user_id" IS NULL OR "referred_by_user_id" <> "id");

-- Config-rijen. De code valt via getConfigNumberOrDefault op dezelfde defaults terug.
INSERT INTO "platform_config" (key, value, description) VALUES
  ('duo_pause_max_days', '28', 'Pauzestand: maximale duur van één pauze in dagen'),
  ('duo_pause_cooldown_days', '14', 'Pauzestand: dagen na het einde van een pauze voordat een duo opnieuw kan pauzeren'),
  ('founding_duo_count', '250', 'Founding Duo: de eerste N duo''s van een regio krijgen het blijvende label (0 = uit)')
ON CONFLICT (key) DO NOTHING;
