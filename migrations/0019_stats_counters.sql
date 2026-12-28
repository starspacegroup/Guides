-- First-party page-view analytics (admin-only).
--
-- Everything here is a daily AGGREGATE counter written by the pageViewsHandler
-- server hook. There are no raw request rows, no cookies, no identifiers and no
-- IP addresses anywhere in this feature — which is what lets it ship without a
-- consent banner.
--
-- Cardinality is bounded by construction:
--   * path_key is the SvelteKit ROUTE ID ('/blog/[slug]'), never the URL, so a
--     million posts are one row and slugs/query strings can't leak in here.
--   * referrers are stored host-only ('(direct)' when absent or same-site).
--   * country is the edge-provided ISO 3166-1 alpha-2 code (request.cf.country),
--     never derived from an IP by us; '(unknown)' in local dev.
--   * dimension values come from a small closed vocabulary (see 0019-equivalent
--     comment on view_dimension_daily below).
--
-- All six tables in this feature are pruned together by
-- the stats page; without that they grow one row per day forever.

-- Route-level daily counters — the spine of the traffic panel.
CREATE TABLE IF NOT EXISTS page_view_daily (
	day TEXT NOT NULL,           -- 'YYYY-MM-DD' (UTC)
	path_key TEXT NOT NULL,      -- SvelteKit route id
	views INTEGER NOT NULL DEFAULT 0,
	-- Signed-in VIEWS, not signed-in visitors: there are no visitors to count.
	signed_in INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, path_key)
);

-- Totals-only hourly counters. The daily table can't resolve a "1 day" traffic
-- window — it renders as two fat bars (yesterday + today so far) — so this backs
-- that window with 24 real buckets. Deliberately carries NO path/referrer/
-- country/dimension breakdown, which is what keeps it at 24 rows per day.
CREATE TABLE IF NOT EXISTS page_view_hourly (
	day TEXT NOT NULL,           -- 'YYYY-MM-DD' (UTC)
	hour INTEGER NOT NULL,       -- 0-23 (UTC)
	views INTEGER NOT NULL DEFAULT 0,
	signed_in INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, hour)
);

-- Referrers, host only. The full referring URL is never stored.
CREATE TABLE IF NOT EXISTS referrer_daily (
	day TEXT NOT NULL,
	referrer_host TEXT NOT NULL, -- bare host, or '(direct)'
	views INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, referrer_host)
);

-- Country aggregates. ~250 countries x days keeps this bounded.
CREATE TABLE IF NOT EXISTS country_view_daily (
	day TEXT NOT NULL,
	country TEXT NOT NULL,       -- ISO 3166-1 alpha-2, 'T1' (Tor), or '(unknown)'
	views INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, country)
);

-- One generic daily-aggregate table for every low-cardinality audience
-- dimension, so adding a dimension is a new `dimension` value rather than a
-- migration:
--   os        ('Windows', 'Android', ...)        from Sec-CH-UA-Platform / coarse UA
--   browser   ('Chrome', 'Safari', ...)          from Sec-CH-UA / coarse UA
--   device    ('mobile' | 'tablet' | 'desktop')  from Sec-CH-UA-Mobile / coarse UA
--   language  ('en-US', 'pt-BR', ...)            from Accept-Language (first tag)
--   viewport  ('under-640' | '640-1023' | '1024-1535' | '1536-plus')
--             from the client beacon (bucketed innerWidth, CSS px)
--
-- Buckets only. The raw User-Agent string is read transiently in the hook and
-- NEVER stored — a full UA is quasi-identifying, a value from a closed list is
-- not. Unrecognized input lands on '(unknown)' / '(other)' rather than passing
-- through.
CREATE TABLE IF NOT EXISTS view_dimension_daily (
	day TEXT NOT NULL,
	dimension TEXT NOT NULL,     -- 'os' | 'browser' | 'device' | 'language' | 'viewport'
	value TEXT NOT NULL,         -- bucketed value, '(unknown)' fallback
	views INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, dimension, value)
);
-- Platform usage counters (admin-only).
--
-- Cloudflare bills every Function invocation, which is a strictly LARGER set
-- than `page_view_daily` counts: that table deliberately records only non-bot
-- HTML GET 200s on matched routes, while billing also includes bots, /api/*
-- calls, redirects, 404s and non-GET requests. On the Workers Free plan the
-- whole account shares 100,000 requests per UTC day and the site simply stops
-- serving when that runs out, so operators need the billable number, not the
-- human-visitor number. The gap between the two is usually bot traffic.
--
-- One row per UTC day. Counted in-process and flushed on a rate limit (see
-- src/lib/utils/usage.ts) so the meter does not cost one D1 write per request.
-- Counts can be lost when an isolate is evicted holding an unflushed remainder,
-- so this is a slight UNDER-count and a floor — Cloudflare's dashboard remains
-- the source of truth; this exists to give early warning.
CREATE TABLE IF NOT EXISTS platform_usage_daily (
	day TEXT PRIMARY KEY,        -- 'YYYY-MM-DD' (UTC)
	-- Every request that reached the Worker, billable or not.
	requests INTEGER NOT NULL DEFAULT 0,
	-- Subset that never reaches SvelteKit routing (404s, asset misses).
	not_found INTEGER NOT NULL DEFAULT 0,
	-- Requests served to bots/crawlers. Excluded from page views but still
	-- billed, and the usual reason billed >> page views.
	bot INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Per-content view counters .
--
-- Backs the "Top content" table on /admin/stats: which published CMS items
-- people actually read, as opposed to which routes get hit. The route counter
-- in page_view_daily collapses every item into one `/[contentType]/[slug]`
-- row, so it cannot answer that.
--
-- Same rule as every other counter here: a daily aggregate keyed on an id the
-- CMS already owns. No per-visitor row, no cookie, no identifier.
--
-- CARDINALITY WARNING — this is the one table in the stack whose size is not
-- bounded by construction. Every other counter is keyed on a fixed route table
-- or a closed bucket vocabulary; this one grows with the catalogue, at up to
-- one row per published item per day. It is pruned by the same retention
-- pass as the rest.
--
-- No foreign key to content_items: a deleted item's history stays readable for
-- the rest of the retention window, and the read path LEFT JOINs so a missing
-- row degrades to the id rather than dropping the count.
CREATE TABLE IF NOT EXISTS content_view_daily (
	day TEXT NOT NULL,
	content_id TEXT NOT NULL,
	views INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, content_id)
);
-- Who the page views probably came from.
--
-- One daily counter per class, written for EVERY counted page view:
--   'human'      probably a real visitor
--   'likely-bot' does not say it is a bot but does not behave like a browser
--   'bot'        a crawler, preview fetcher or monitor that names itself
-- The detailed counters (page_view_daily and the rest) count only 'human' views, so the charts and
-- breakdowns describe real visitors; this table is what shows how much traffic was left out.
--
-- Three rows a day at most, and no identifier of any kind: the User-Agent and other headers are
-- read once to pick the class and never stored. Pruned with the other counters.
CREATE TABLE IF NOT EXISTS traffic_class_daily (
	day TEXT NOT NULL,           -- 'YYYY-MM-DD' (UTC)
	class TEXT NOT NULL,         -- 'human' | 'likely-bot' | 'bot'
	views INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, class)
);
