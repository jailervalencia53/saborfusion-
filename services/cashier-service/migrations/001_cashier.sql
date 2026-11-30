CREATE TABLE IF NOT EXISTS cashier_session (
 id char(64) PRIMARY KEY, expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS cashier_operation (
 id uuid PRIMARY KEY, actor char(64) NOT NULL, request_key uuid NOT NULL,
 request_hash char(64) NOT NULL, path text NOT NULL,
 status varchar(16) NOT NULL DEFAULT 'PENDING', result jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz,
 UNIQUE(actor,request_key), CHECK(status IN ('PENDING','CONFIRMED'))
);
CREATE TABLE IF NOT EXISTS cashier_inbox (
 position bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 event_id uuid NOT NULL UNIQUE, event_type varchar(64) NOT NULL, received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cashier_operation_created ON cashier_operation(created_at);
