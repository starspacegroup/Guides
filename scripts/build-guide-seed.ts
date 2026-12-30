/**
 * Turn the Markdown guides under content/guides/ into the next D1 migration.
 *
 *   bun scripts/build-guide-seed.ts <name> ["Title line"]
 *   bun scripts/build-guide-seed.ts seed_more_cloudflare_guides
 *   bun scripts/build-guide-seed.ts --check
 *   bun scripts/build-guide-seed.ts --update <name> <section>/<slug>...
 *
 * `--update` writes a migration that replaces the body of guides already seeded, only where the
 * row still holds the body the migrations left there.
 *
 * Only guides that no earlier migration seeded are written, so the command is
 * safe to run after every batch of new files. `--check` parses every guide and
 * writes nothing; it fails on a bad file or an unknown section.
 *
 * The parsing and SQL live in src/lib/cms/guideSeed.ts, where they are tested.
 */
import { Database } from 'bun:sqlite';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	buildSeedMigration,
	buildUpdateMigration,
	findSeededGuideKeys,
	parseGuideFile
} from '../src/lib/cms/guideSeed';
import { contentTypeRegistry } from '../src/lib/cms/registry';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const contentDir = join(root, 'content', 'guides');
const migrationsDir = join(root, 'migrations');

const args = process.argv.slice(2);
const isName = (value = '') => /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(value);
const update = args[0] === '--update';
const [nameArg, titleArg] = update ? [args[1]] : args;
const keys = update ? args.slice(2) : [];
const validArgs = update
	? isName(nameArg) && keys.length > 0 && keys.every((key) => /^[a-z0-9-]+\/[a-z0-9-]+$/.test(key))
	: nameArg === '--check'
		? args.length === 1
		: isName(nameArg) && args.length <= 2 && !titleArg?.startsWith('-');
if (!validArgs) {
	console.error(
		'usage: bun scripts/build-guide-seed.ts <snake_case_name> ["Title line"] | --check | --update <snake_case_name> <section>/<slug>...'
	);
	process.exit(2);
}

const guides = readdirSync(contentDir, { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.flatMap((section) =>
		readdirSync(join(contentDir, section.name))
			.filter((file) => file.endsWith('.md'))
			.map((file) => `content/guides/${section.name}/${file}`)
	)
	.map((path) => parseGuideFile(path, readFileSync(join(root, path), 'utf8')));

const slugs = new Set<string>();
for (const guide of guides) {
	const key = `${guide.section}/${guide.slug}`;
	if (slugs.has(key)) {
		console.error(`duplicate guide slug: ${key}`);
		process.exit(1);
	}
	slugs.add(key);
}

const migrationFiles = readdirSync(migrationsDir)
	.filter((file) => /^\d{4}_.*\.sql$/.test(file))
	.sort();
const next = Number(migrationFiles.at(-1)?.slice(0, 4) ?? '0') + 1;
const file = `${String(next).padStart(4, '0')}_${nameArg}.sql`;

if (update) {
	// The bodies as a freshly migrated database holds them.
	const db = new Database(':memory:');
	for (const name of migrationFiles) db.exec(readFileSync(join(migrationsDir, name), 'utf8'));
	const select = db.query<{ body: string }, [string, string]>(
		`SELECT json_extract(i.fields, '$.body') AS body FROM content_items i
		JOIN content_types t ON t.id = i.content_type_id WHERE t.slug = ? AND i.slug = ?`
	);
	const updates = keys.map((key) => {
		const guide = guides.find((entry) => `${entry.section}/${entry.slug}` === key);
		const row = guide && select.get(guide.section, guide.slug);
		if (!guide || !row) {
			console.error(`not a seeded guide: ${key}`);
			process.exit(1);
		}
		return { guide, previousBody: row.body };
	});
	const { sql, guideCount } = buildUpdateMigration({
		title: 'Update guide bodies from content/guides/',
		updates
	});
	if (guideCount === 0) {
		console.log('Those guides already match their files. Nothing written.');
		process.exit(0);
	}
	writeFileSync(join(migrationsDir, file), sql);
	console.log(`migrations/${file}: ${guideCount} guides updated`);
	process.exit(0);
}
const seeded = findSeededGuideKeys(
	migrationFiles.map((file) => readFileSync(join(migrationsDir, file), 'utf8'))
);

const title = titleArg || 'Seed guides from content/guides/';
const { sql, guideCount } = buildSeedMigration({
	title,
	guides,
	sections: contentTypeRegistry,
	seeded
});

if (nameArg === '--check') {
	console.log(`${guides.length} guides parse; ${guideCount} not yet in a migration.`);
	process.exit(0);
}

if (guideCount === 0) {
	console.log('Every guide is already in a migration. Nothing written.');
	process.exit(0);
}

writeFileSync(join(migrationsDir, file), sql);
console.log(`migrations/${file}: ${guideCount} guides`);
