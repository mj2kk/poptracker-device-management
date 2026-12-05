ALTER TABLE enrollment_codes ADD COLUMN replaces_token_hash BINARY(32) NULL, ALGORITHM=INSTANT;
