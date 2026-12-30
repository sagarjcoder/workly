CREATE TABLE planning (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 project_id bigint NOT NULL REFERENCES projects ON DELETE CASCADE,
 category text NOT NULL CHECK (category IN ('field','milestone','release','template','rule','view','dashboard')),
 name text NOT NULL, detail text NOT NULL DEFAULT '', target date, owner_id bigint REFERENCES users ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX planning_project ON planning(project_id);
CREATE UNIQUE INDEX planning_names ON planning(project_id,category,lower(name),coalesce(owner_id,0));
ALTER TABLE issues ADD COLUMN start_on date,
 ADD COLUMN milestone_id bigint REFERENCES planning ON DELETE SET NULL,
 ADD COLUMN repeat_every text NOT NULL DEFAULT '',
 ADD COLUMN next_run date;
CREATE INDEX due_recurring ON issues(next_run) WHERE next_run IS NOT NULL AND NOT archived;
CREATE INDEX due_reminders ON issues(due_date) WHERE NOT archived AND status<>'DONE';
CREATE TABLE issue_people (
 issue_id bigint REFERENCES issues ON DELETE CASCADE, user_id bigint REFERENCES users ON DELETE CASCADE,
 PRIMARY KEY (issue_id,user_id)
);
CREATE TABLE issue_values (
 issue_id bigint REFERENCES issues ON DELETE CASCADE, field_id bigint REFERENCES planning ON DELETE CASCADE,
 value text NOT NULL, PRIMARY KEY(issue_id,field_id)
);
CREATE TABLE rule_runs (
 rule_id bigint REFERENCES planning ON DELETE CASCADE, issue_id bigint REFERENCES issues ON DELETE CASCADE,
 due date NOT NULL, PRIMARY KEY(rule_id,issue_id,due)
);
CREATE TABLE audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
 actor_id bigint, org_id bigint, project_id bigint, issue_id bigint, action text NOT NULL
);
CREATE INDEX audit_recent ON audit_events(org_id,id DESC);
CREATE TABLE instance_admin (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), brand text NOT NULL DEFAULT 'Workly',
 logo text NOT NULL DEFAULT '', quota_mb integer NOT NULL DEFAULT 0,
 backup_hour integer NOT NULL DEFAULT -1, retention integer NOT NULL DEFAULT 7
);
INSERT INTO instance_admin DEFAULT VALUES;
CREATE TABLE snapshots (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, started timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL, size bigint NOT NULL DEFAULT 0, filename text NOT NULL
);
CREATE TABLE delivery_queue (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, issue_id bigint REFERENCES issues ON DELETE CASCADE,
 event text NOT NULL, payload jsonb NOT NULL, attempts integer NOT NULL DEFAULT 0,
 due timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE issue_commits (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, issue_id bigint REFERENCES issues ON DELETE CASCADE,
 label text NOT NULL, url text NOT NULL, merged boolean NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(issue_id,url)
);
CREATE FUNCTION clear_project_people() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM issue_people WHERE user_id=OLD.user_id AND issue_id IN (SELECT id FROM issues WHERE project_id=OLD.project_id);
 RETURN OLD;
END $$;
CREATE TRIGGER remove_collaborators AFTER DELETE ON project_members FOR EACH ROW EXECUTE FUNCTION clear_project_people();
