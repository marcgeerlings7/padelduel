-- Datamigratie (verzoek PO 2026-12-02): de productieregio "Utrecht" heet
-- voortaan "Zwolle" (slug zwolle). Idempotent en veilig op elke omgeving:
-- doet niets als er geen regio 'utrecht' is (lege/test-database) of als er al
-- een regio 'zwolle' bestaat (dev-seed heeft beide; slug is uniek).
UPDATE "region"
SET "name" = 'Zwolle', "slug" = 'zwolle'
WHERE "slug" = 'utrecht'
  AND NOT EXISTS (SELECT 1 FROM "region" WHERE "slug" = 'zwolle');
