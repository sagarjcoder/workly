ALTER TABLE issues ADD COLUMN kind text NOT NULL DEFAULT 'Task' CHECK(kind IN ('Task','Bug','Story','Epic','Improvement')),
 ADD COLUMN archived boolean NOT NULL DEFAULT false,
 ADD COLUMN parent_id bigint REFERENCES issues(id) ON DELETE SET NULL,
 ADD COLUMN blocker_id bigint REFERENCES issues(id) ON DELETE SET NULL;
CREATE TABLE issue_files (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 issue_id bigint NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
 uploader_id bigint NOT NULL REFERENCES users(id),
 name text NOT NULL, content bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX issue_files_issue ON issue_files(issue_id);
CREATE TABLE issue_hours (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 issue_id bigint NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
 author_id bigint NOT NULL REFERENCES users(id),
 minutes int NOT NULL CHECK(minutes BETWEEN 1 AND 1440),
 note text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX issue_hours_issue ON issue_hours(issue_id);
