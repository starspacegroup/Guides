-- Admin audit log: one row per successful admin change, never per page view. The actor and target
-- are snapshots, not foreign keys, so a row outlives the user it names. `detail_json` is scrubbed of
-- secrets and size-bounded by src/lib/server/audit.ts. Rows older than 365 days are pruned.
CREATE TABLE IF NOT EXISTS admin_actions (
	id TEXT PRIMARY KEY,
	actor_id TEXT,
	actor_login TEXT NOT NULL,
	action TEXT NOT NULL,
	target_type TEXT,
	target_id TEXT,
	summary TEXT NOT NULL,
	detail_json TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_actions_created_at ON admin_actions (created_at);
CREATE INDEX IF NOT EXISTS idx_admin_actions_action ON admin_actions (action, created_at);
