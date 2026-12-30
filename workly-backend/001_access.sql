ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version bigint NOT NULL DEFAULT 0;
CREATE TABLE email_codes (
 email text NOT NULL, purpose text NOT NULL, digest bytea NOT NULL, expires timestamptz NOT NULL,
 PRIMARY KEY(email,purpose)
);
CREATE TABLE mail_jobs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, recipient text NOT NULL,
 subject text NOT NULL, body text NOT NULL, due timestamptz NOT NULL DEFAULT now(), attempts int NOT NULL DEFAULT 0
);
CREATE INDEX mail_ready ON mail_jobs(due);
CREATE TABLE access_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id bigint REFERENCES organizations(id) ON DELETE CASCADE,
 actor_id bigint NOT NULL, member_id bigint NOT NULL, action text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
