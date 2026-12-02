-- Datamigratie (verzoek PO 2026-12-02): het account van de PO wordt admin op
-- productie, zodat Beheer bereikbaar is. Het e-mailadres staat bewust niet in
-- de repo; er wordt gematcht op de md5 van het (lowercase) adres.
-- Idempotent en veilig op elke omgeving: doet niets als het account niet
-- bestaat, niet geactiveerd is of al admin is. Wordt gelogd in audit_log.
WITH promoted AS (
  UPDATE "app_user"
  SET "role" = 'admin'
  WHERE md5(lower("email")) = '394739a762a9790925a1d5ae477f7cb6'
    AND "is_active" = true
    AND "role" <> 'admin'
  RETURNING "id"
)
INSERT INTO "audit_log" ("entity_type", "entity_id", "action", "performed_by", "payload")
SELECT 'app_user', "id", 'user_role_changed', NULL, '{"from":"USER","to":"ADMIN","via":"migration 20261202150000_promote_po_admin"}'::jsonb
FROM promoted;
