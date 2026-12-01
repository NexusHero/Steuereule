-- ADR-0052 amendment 12: back-channel logout is off for every client. On logout the OAuth provider POSTs to the
-- address a client registered, from inside the network that reaches the database; a target stored before the
-- registration refused it is cleared so no logout reaches it. Data only: the columns stay, the plugin's schema
-- names them.
UPDATE "OauthClient"
SET "backchannelLogoutUri" = NULL, "backchannelLogoutSessionRequired" = NULL
WHERE "backchannelLogoutUri" IS NOT NULL OR "backchannelLogoutSessionRequired" IS NOT NULL;
