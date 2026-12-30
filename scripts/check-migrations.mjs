#!/usr/bin/env node
/**
 * Fail when a migration that is already on main was edited or removed, or when
 * two migrations share a number. D1 records applied files by name and never
 * re-runs them, so either mistake leaves the live schema behind the repository.
 *
 *   node scripts/check-migrations.mjs
 *
 * MIGRATIONS_BASE is the ref to compare with (default origin/main). Run it from
 * the repository root.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * @param {Map<string, string>} base file name to contents on the base ref
 * @param {Map<string, string>} current file name to contents in the working tree
 * @returns {string[]}
 */
export function findMigrationProblems(base, current) {
	const problems = [];
	for (const [file, contents] of base) {
		if (!current.has(file)) {
			problems.push(`${file} is missing. Restore it, or merge the base branch.`);
		} else if (current.get(file) !== contents) {
			problems.push(`${file} was edited. Put the change in a new migration.`);
		}
	}
	const byNumber = new Map();
	for (const file of new Set([...base.keys(), ...current.keys()])) {
		// A removed base file is already reported above.
		if (!current.has(file)) continue;
		const number = file.slice(0, 4);
		byNumber.set(number, [...(byNumber.get(number) ?? []), file]);
	}
	for (const [number, files] of byNumber) {
		if (files.length > 1) {
			problems.push(`number ${number} is used twice: ${files.join(', ')}.`);
		}
	}
	return problems;
}

const isMigration = (/** @type {string} */ file) => /^\d{4}_.*\.sql$/.test(file);
const git = (/** @type {string[]} */ ...args) =>
	execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function main() {
	if (process.argv.length > 2) {
		console.error('usage: node scripts/check-migrations.mjs (set MIGRATIONS_BASE to change ref)');
		process.exit(2);
	}
	const ref = process.env.MIGRATIONS_BASE || 'origin/main';
	let base;
	try {
		base = new Map(
			git('ls-tree', '--name-only', ref, 'migrations/')
				.split('\n')
				.map((path) => path.replace(/^migrations\//, ''))
				.filter(isMigration)
				.map((file) => [file, git('show', `${ref}:migrations/${file}`)])
		);
	} catch (err) {
		console.error(`check-migrations: cannot read ${ref}: ${/** @type {Error} */ (err).message}`);
		process.exit(1);
	}
	const current = new Map(
		readdirSync('migrations')
			.filter(isMigration)
			.map((file) => [file, readFileSync(`migrations/${file}`, 'utf8')])
	);

	const problems = findMigrationProblems(base, current);
	if (problems.length) {
		console.error(`check-migrations: compared with ${ref}`);
		for (const problem of problems) console.error(`  - ${problem}`);
		process.exit(1);
	}
	console.log(`check-migrations: ok — ${base.size} migrations on ${ref} are unchanged.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
