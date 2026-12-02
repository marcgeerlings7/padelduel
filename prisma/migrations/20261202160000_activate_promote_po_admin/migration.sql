-- Datamigratie (verzoek PO 2026-12-02): het account waarmee de PO zich op
-- productie heeft geregistreerd wordt geactiveerd (er is nog geen e-maildienst
-- gekoppeld, dus de activatiemail komt niet aan) en admin gemaakt.
-- 20261202150000_promote_po_admin vond geen account (ander e-mailadres).
-- E-mailadres bewust niet in de repo: match op md5 van het lowercase adres.
-- Idempotent: doet niets als het account niet bestaat of al actieve admin is.
UPDATE "app_user"
SET "is_active" = true, "activated_at" = COALESCE("activated_at", CURRENT_TIMESTAMP)
WHERE md5(lower("email")) = '1fe4da821822bfe2fae2ad345301a708' AND "is_active" = false;

WITH promoted AS (
  UPDATE "app_user"
  SET "role" = 'admin'
  WHERE md5(lower("email")) = '1fe4da821822bfe2fae2ad345301a708' AND "role" <> 'admin'
  RETURNING "id"
)
INSERT INTO "audit_log" ("entity_type", "entity_id", "action", "performed_by", "payload")
SELECT 'app_user', "id", 'user_role_changed', NULL, '{"from":"USER","to":"ADMIN","via":"migration 20261202160000_activate_promote_po_admin"}'::jsonb
FROM promoted;
