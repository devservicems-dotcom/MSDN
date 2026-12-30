-- Les Skills intégrés avaient un identifiant NULL : impossible de les attacher à un agent.
UPDATE skills SET id = lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-a'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6))) WHERE id IS NULL;
