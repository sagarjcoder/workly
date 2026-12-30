ALTER TABLE columns ADD COLUMN mapped_status text CHECK (mapped_status IN ('TO_DO','IN_PROGRESS','IN_REVIEW','DONE'));
ALTER TABLE projects ADD COLUMN revision bigint NOT NULL DEFAULT 0;
