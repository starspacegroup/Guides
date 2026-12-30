#!/usr/bin/env node
/**
 * Fail loudly when wrangler.toml binds Cloudflare resources it shouldn't.
 *
 * Why this exists: Cloudflare binds D1 and KV by **id**. `database_name` is a
 * label wrangler never checks against the account. So a copied id silently
 * attaches your app to another project's database and every query succeeds.
 * NebulaKit shipped real ids in its template; six derived projects inherited
 * them and shared one D1 + one KV, including OAuth secrets and a GitHub PAT.
 *
 * Three failure modes, all silent without this check:
 *   1. placeholder left in place        -> you'd deploy against a bogus id
 *   2. a KNOWN-SHARED id pasted back in -> you'd rejoin the shared database
 *   3. preview_id === id                -> `wrangler dev` writes into prod
 *
 * Run standalone, or via the pre* hooks in package.json.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Optional path arg so the same guard can vet any derived project's config:
//   node scripts/check-bindings.mjs ../../other-project/wrangler.toml
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.length > 1 || args[0]?.startsWith('-')) {
	console.error('usage: node scripts/check-bindings.mjs [path/to/wrangler.toml]');
	process.exit(2);
}
const CONFIG = args[0] ?? join(root, 'wrangler.toml');

// Ids that leaked through the template. Never legitimate in a derived project.
const QUARANTINED = new Map([
	['bd776be3-9823-4763-abb1-c18b40931456', 'shared nebulakit-db (D1)'],
	['12a6576334dd4e16bf1e08d5cc1fac4a', 'shared KV namespace'],
	['e9b0a93432b1406786dc7b9b334da90d', 'shared KV preview namespace']
]);

const PLACEHOLDER = /REPLACE_ME/;

let toml;
try {
	toml = readFileSync(CONFIG, 'utf8');
} catch {
	console.error(`check-bindings: cannot read ${CONFIG}`);
	process.exit(1);
}

// Deliberately line-based rather than a TOML parse: this must run before deps
// are guaranteed installed, and the shapes we care about are single lines.
const lines = toml.split('\n');
const problems = [];
const seen = { id: null, preview_id: null };
// Ids bound to Pages preview deployments, under [[env.preview.*]] tables.
const preview = [];
let inPreview = false;

lines.forEach((raw, i) => {
	const line = raw.trim();
	if (!line || line.startsWith('#')) return;
	const table = line.match(/^\[+([^\]]+)\]+/);
	if (table) inPreview = table[1].startsWith('env.preview');
	const m = line.match(/^(database_id|preview_database_id|id|preview_id)\s*=\s*"([^"]*)"/);
	if (!m) return;
	const [, key, value] = m;
	const at = `wrangler.toml:${i + 1}`;

	if (PLACEHOLDER.test(value)) {
		problems.push(`${at}  ${key} is still a placeholder (${value}).`);
		return;
	}
	if (QUARANTINED.has(value)) {
		problems.push(
			`${at}  ${key} points at the ${QUARANTINED.get(value)}.\n` +
				`             That id belongs to no single project — it is the one this\n` +
				`             template leaked. Create your own resource instead.`
		);
		return;
	}
	if (inPreview) {
		preview.push({ key, value, at });
		return;
	}
	if (key === 'id') seen.id = value;
	if (key === 'preview_id') seen.preview_id = value;
	if (key === 'database_id') seen.database_id = value;
	if (key === 'preview_database_id') seen.preview_database_id = value;
});

if (seen.id && seen.preview_id && seen.id === seen.preview_id) {
	problems.push(
		`KV preview_id is identical to id (${seen.id}).\n` +
			`             \`wrangler dev\` would write into the production namespace.`
	);
}
if (seen.database_id && seen.preview_database_id && seen.database_id === seen.preview_database_id) {
	problems.push(
		`preview_database_id is identical to database_id (${seen.database_id}).\n` +
			`             Preview/dev writes would land in the production database.`
	);
}

for (const { key, value, at } of preview) {
	const production = key === 'id' ? seen.id : seen.database_id;
	if (value === production) {
		problems.push(
			`${at}  env.preview ${key} is the production id (${value}).\n` +
				`             Preview deployments would use production data.`
		);
	}
}

if (problems.length) {
	console.error('\n  ✗ Cloudflare bindings are not safe to use:\n');
	for (const p of problems) console.error(`    - ${p}`);
	console.error(`
  Fix:
    wrangler d1 create <project>-db
    wrangler kv namespace create "KV"
    wrangler kv namespace create "KV" --preview

  Paste the returned ids into wrangler.toml. One set per project — never
  reuse another project's ids.
  See content/guides/cloudflare/01-bind-your-own-d1-and-kv.md.
`);
	process.exit(1);
}

console.log('check-bindings: ok — no placeholder, shared, or aliased ids.');
