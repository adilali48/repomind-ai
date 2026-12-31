CREATE TABLE IF NOT EXISTS rm_sessions (
  digest text PRIMARY KEY, uid bigint NOT NULL, login text NOT NULL, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS rm_chats (
  uid bigint NOT NULL, repo text NOT NULL, revision text NOT NULL,
  turns jsonb NOT NULL, updated timestamptz DEFAULT now() NOT NULL,
  PRIMARY KEY(uid,repo,revision)
);
CREATE TABLE IF NOT EXISTS rm_usage (
  uid bigint NOT NULL, day date DEFAULT current_date NOT NULL,
  used integer NOT NULL, PRIMARY KEY(uid,day)
);
