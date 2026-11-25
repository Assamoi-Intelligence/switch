-- La colonne a été créée sans valeur par défaut : toute insertion sans date échouait.
ALTER TABLE audit_log ALTER COLUMN created_at SET DEFAULT now();