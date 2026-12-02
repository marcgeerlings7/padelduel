-- QR-check-in, signalen en badges (akkoord PO 2026-12-02).
-- Check-in: het ene duo toont een kortlevende code (QR), het andere duo
-- scant hem op de baan. "Baanbevestigd" = checked_in_at IS NOT NULL
-- (afgeleid). Locatie is optioneel en wordt NIET bewaard: de coördinaten
-- van de code-aanmaker staan er alleen tot de scan (of tot een nieuwe code)
-- en worden dan gewist; alleen de uitkomst (binnen afstand ja/nee) blijft.
ALTER TABLE "challenge"
  ADD COLUMN "check_in_code" VARCHAR(8),
  ADD COLUMN "check_in_code_expires_at" TIMESTAMP(3),
  ADD COLUMN "check_in_code_duo_id" UUID,
  ADD COLUMN "check_in_lat" DOUBLE PRECISION,
  ADD COLUMN "check_in_lng" DOUBLE PRECISION,
  ADD COLUMN "checked_in_at" TIMESTAMP(3),
  ADD COLUMN "check_in_nearby" BOOLEAN;

CREATE UNIQUE INDEX "challenge_check_in_code_key" ON "challenge"("check_in_code");

ALTER TABLE "challenge"
  ADD CONSTRAINT "challenge_check_in_code_duo_id_fkey"
  FOREIGN KEY ("check_in_code_duo_id") REFERENCES "duo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "challenge"
  ADD CONSTRAINT "chk_challenge_check_in_code_complete"
  CHECK ("check_in_code" IS NULL OR ("check_in_code_expires_at" IS NOT NULL AND "check_in_code_duo_id" IS NOT NULL));

INSERT INTO "platform_config" ("key", "value", "description") VALUES
  ('check_in_code_valid_minutes', '15', 'QR-check-in: hoe lang een check-incode geldig is'),
  ('check_in_max_distance_m', '500', 'QR-check-in: maximale afstand tussen beide telefoons om als "op dezelfde plek" te tellen'),
  ('signal_window_days', '60', 'Signalen: periode waarover wedstrijden bekeken worden'),
  ('signal_pair_min_matches', '4', 'Signalen: aantal wedstrijden tussen dezelfde twee duo''s dat een melding geeft'),
  ('signal_rating_gain_points', '150', 'Signalen: ratingwinst binnen de periode die een melding geeft'),
  ('signal_unverified_min_matches', '5', 'Signalen: aantal wedstrijden zonder enige check-in dat een melding geeft')
ON CONFLICT ("key") DO NOTHING;
