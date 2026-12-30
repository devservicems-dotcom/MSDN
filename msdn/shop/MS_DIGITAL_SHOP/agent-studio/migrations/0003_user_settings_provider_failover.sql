-- Active le pool de secours multi-fournisseurs à la demande de chaque membre.
-- Désactivé par défaut : les règles de routage individuelles des agents restent inchangées.
ALTER TABLE user_settings
ADD COLUMN provider_failover_enabled INTEGER NOT NULL DEFAULT 0;
