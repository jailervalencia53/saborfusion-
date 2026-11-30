BEGIN;
CREATE TABLE IF NOT EXISTS notification_migration (id text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS customer_attention (
 id uuid PRIMARY KEY, grant_id uuid NOT NULL, session_id uuid NOT NULL, table_id uuid NOT NULL, table_number integer NOT NULL,
 reason varchar(24) NOT NULL CHECK(reason IN ('HELP','CUTLERY','NAPKINS','ORDER','WATER','OTHER')),
 comment varchar(300) NOT NULL DEFAULT '', status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ATTENDING','RESOLVED')),
 version integer NOT NULL DEFAULT 0, idempotency_key uuid NOT NULL,request_hash char(64) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), attended_at timestamptz,resolved_at timestamptz,
 UNIQUE(grant_id,idempotency_key),
 CHECK((status='PENDING' AND attended_at IS NULL AND resolved_at IS NULL) OR (status='ATTENDING' AND attended_at IS NOT NULL AND resolved_at IS NULL) OR (status='RESOLVED' AND attended_at IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS attention_grant_created ON customer_attention(grant_id,created_at DESC);
CREATE INDEX IF NOT EXISTS attention_status_created ON customer_attention(status,created_at DESC);
CREATE TABLE IF NOT EXISTS attention_audit (
 id uuid PRIMARY KEY,request_id uuid NOT NULL REFERENCES customer_attention(id),actor varchar(128) NOT NULL,
 from_status varchar(16) NOT NULL,to_status varchar(16) NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS attention_outbox (
 id uuid PRIMARY KEY,request_id uuid NOT NULL REFERENCES customer_attention(id),version integer NOT NULL,grant_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),published_at timestamptz,UNIQUE(request_id,version)
);
CREATE INDEX IF NOT EXISTS attention_outbox_pending ON attention_outbox(created_at) WHERE published_at IS NULL;
INSERT INTO notification_migration(id) VALUES('202611290001_attention') ON CONFLICT DO NOTHING;
COMMIT;
