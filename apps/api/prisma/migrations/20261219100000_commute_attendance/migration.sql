-- Retain the distinction between an explicit zero and an unanswered question.
ALTER TABLE "Arbeitsweg"
    ADD COLUMN "homeofficeAbzug" BOOLEAN,
    ADD COLUMN "urlaubstageBekannt" BOOLEAN,
    ADD COLUMN "krankheitstageBekannt" BOOLEAN,
    ADD COLUMN "homeofficeTageBekannt" BOOLEAN,
    ADD COLUMN "zweiterWegFeiertageRegion" TEXT;
