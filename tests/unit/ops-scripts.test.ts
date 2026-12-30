/** The guard scripts (testing/strict-command-line-tools, cloudflare/d1-migrations-are-immutable). */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { findMigrationProblems } from '../../scripts/check-migrations.mjs';

const root = resolve(__dirname, '../..');
const run = (command: string, args: string[], cwd = root) =>
	spawnSync(command, args, { cwd, encoding: 'utf8' });

const base = new Map([
	['0001_a.sql', 'one'],
	['0002_b.sql', 'two']
]);

describe('findMigrationProblems', () => {
	it('passes when migrations are only added', () => {
		expect(findMigrationProblems(base, new Map([...base, ['0003_c.sql', 'x']]))).toEqual([]);
	});

	it('names an edited, a missing and a duplicate-numbered migration', () => {
		expect(findMigrationProblems(base, new Map([...base, ['0001_a.sql', 'changed']]))).toEqual([
			expect.stringContaining('0001_a.sql was edited')
		]);
		expect(findMigrationProblems(base, new Map([['0001_a.sql', 'one']]))).toEqual([
			expect.stringContaining('0002_b.sql is missing')
		]);
		expect(findMigrationProblems(base, new Map([...base, ['0002_c.sql', 'x']]))).toEqual([
			expect.stringContaining('number 0002')
		]);
	});
});

describe('check-migrations.mjs', () => {
	const home = join(homedir(), '.tmp');
	mkdirSync(home, { recursive: true });
	const repo = mkdtempSync(join(home, 'check-migrations-'));
	afterAll(() => rmSync(repo, { recursive: true, force: true }));
	const script = join(root, 'scripts/check-migrations.mjs');
	const git = (...args: string[]) =>
		run('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], repo);

	it('compares the working tree with the base ref', () => {
		git('init', '-q');
		mkdirSync(join(repo, 'migrations'));
		writeFileSync(join(repo, 'migrations/0001_a.sql'), 'one\n');
		git('add', '.');
		git('commit', '-qm', 'base');
		const check = () =>
			spawnSync('node', [script], {
				cwd: repo,
				encoding: 'utf8',
				env: { ...process.env, MIGRATIONS_BASE: 'HEAD' }
			});
		expect(check().status).toBe(0);
		writeFileSync(join(repo, 'migrations/0001_a.sql'), 'two\n');
		const failed = check();
		expect(failed.status).toBe(1);
		expect(failed.stderr).toContain('0001_a.sql was edited');
	});

	it('fails when the base ref cannot be read, and refuses arguments', () => {
		const missing = spawnSync('node', [script], {
			cwd: root,
			encoding: 'utf8',
			env: { ...process.env, MIGRATIONS_BASE: 'no-such-ref' }
		});
		expect(missing.status).toBe(1);
		expect(missing.stderr).toContain('no-such-ref');
		expect(run('node', [script, '--fix']).status).toBe(2);
	});
});

describe('argument refusal', () => {
	it.each([[['--warn']], [['a.toml', 'b.toml']]])('check-bindings %j exits 2', (args) => {
		expect(run('node', ['scripts/check-bindings.mjs', ...args]).status).toBe(2);
	});

	it.each([[['--check', 'extra']], [['name', 'Title', 'extra']], [['--dry-run']]])(
		'build-guide-seed %j exits 2 and writes nothing',
		(args) => {
			const result = run('bun', ['scripts/build-guide-seed.ts', ...args]);
			expect(result.status).toBe(2);
			expect(run('git', ['status', '--porcelain', 'migrations']).stdout).toBe('');
		}
	);

	it('accepts the real config and points a failure at a guide that exists', () => {
		expect(run('node', ['scripts/check-bindings.mjs']).status).toBe(0);
		const bad = join(homedir(), '.tmp', `bindings-${process.pid}.toml`);
		writeFileSync(
			bad,
			'[[d1_databases]]\ndatabase_id = "p"\n[[env.preview.d1_databases]]\ndatabase_id = "p"\n'
		);
		const result = run('node', ['scripts/check-bindings.mjs', bad]);
		rmSync(bad);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('env.preview');
		expect(result.stderr).toContain('content/guides/cloudflare/01-bind-your-own-d1-and-kv.md');
	});
});
