-- Counters that limit how often one caller may do something costly (sign-in starts, setup attempts,
-- chat and voice). `who` is a SHA-256, never the address or user id itself. A row is one fixed window.
CREATE TABLE IF NOT EXISTS request_limits (
	scope TEXT NOT NULL,
	who TEXT NOT NULL,
	window_start INTEGER NOT NULL,
	hits INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (scope, who, window_start)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_request_limits_window ON request_limits (window_start);
