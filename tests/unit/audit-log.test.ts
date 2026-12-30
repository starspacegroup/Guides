import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
	AUDIT_DETAIL_MAX_CHARS,
	AUDIT_RULES,
	allowedBodyFields,
	auditAround,
	auditSeverity,
	formActionName,
	formActionSucceeded,
	listAudit,
	listAuditActions,
	pruneAudit,
	recordAudit,
	ruleFor,
	scrubDetail,
	toAuditEvent
} from '../../src/lib/server/audit';
import { auditHandler } from '../../src/hooks.server';
import { load } from '../../src/routes/admin/audit/+page.server';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const json = (body: unknown) =>
	new Request('https://x.test/api', {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});

function event(db: unknown, over: Record<string, unknown> = {}) {
	return {
		route: { id: '/api/admin/users/[id]' },
		url: new URL('https://x.test/api/admin/users/7'),
		request: json({ isAdmin: true, password: 'hunter2' }),
		params: { id: '7' },
		locals: { user: { id: 'o', login: 'owner', isOwner: true } },
		platform: { env: { DB: db } },
		...over
	} as any;
}

describe('audit detail', () => {
	it('never stores a value under a secret-looking key, and stays bounded', () => {
		const names = fc.constantFrom('apiKey', 'clientSecret', 'password', 'token', 'code');
		fc.assert(
			fc.property(names, fc.stringMatching(/^[A-Z]{12,30}$/), (name, value) => {
				expect(scrubDetail({ a: { [name]: value } })).not.toContain(value);
			})
		);
		const big = Array.from({ length: 20 }, () => 'x'.repeat(500));
		expect(scrubDetail(big)!.length).toBeLessThanOrEqual(AUDIT_DETAIL_MAX_CHARS);
		expect(scrubDetail(undefined)).toBeNull();
		const loop: Record<string, unknown> = {};
		loop.self = loop;
		expect(scrubDetail(loop)).toContain('too deep');
		expect(scrubDetail({ n: 1n })).toContain('n');
	});

	it('reads only allowlisted JSON fields', async () => {
		expect(await allowedBodyFields(json({ isAdmin: true, x: 1 }), ['isAdmin'])).toEqual({
			isAdmin: true
		});
		expect(await allowedBodyFields(json({ a: 1 }), undefined)).toEqual({});
		const text = new Request('https://x.test', { method: 'POST', body: 'hi' });
		expect(await allowedBodyFields(text, ['a'])).toEqual({});
	});

	it('knows which requests are auditable and how serious they are', () => {
		expect(ruleFor('GET', '/api/cms/[type]')).toBeNull();
		expect(ruleFor('POST', null)).toBeNull();
		expect(ruleFor('POST', '/x', 'save')).toBeNull();
		expect(ruleFor('POST', '/api/reset')?.action).toBe('site.reset');
		expect(formActionName(new URL('https://x.test/p?/save'))).toBe('save');
		expect(formActionName(new URL('https://x.test/p?a=1'))).toBeNull();
		expect(auditSeverity('site.reset')).toBe('critical');
		expect(auditSeverity('user.delete')).toBe('warning');
		expect(auditSeverity('ai_key.create')).toBe('notice');
		expect(auditSeverity('content.create')).toBe('info');
	});

	it('every rule names a route and method that exist', () => {
		for (const key of Object.keys(AUDIT_RULES)) {
			const [method, route] = key.split(' ');
			if (method === 'ACTION') {
				const [page, action] = route.split('?/');
				expect(readFileSync(join('src/routes', page, '+page.server.ts'), 'utf8'), key).toContain(
					`${action}: async`
				);
				continue;
			}
			const file = join('src/routes', route, '+server.ts');
			expect(statSync(file).isFile(), key).toBe(true);
			expect(readFileSync(file, 'utf8'), key).toMatch(
				new RegExp(`export (const|async function) ${method}\\b`)
			);
		}
		expect(readdirSync('src/routes/api').length).toBeGreaterThan(0);
	});

	it('reads form action results', async () => {
		const form = {
			request: new Request('https://x.test', { headers: { 'x-sveltekit-action': 'true' } })
		} as any;
		const plain = { request: new Request('https://x.test') } as any;
		expect(await formActionSucceeded(new Response('', { status: 500 }), form)).toBe(false);
		expect(await formActionSucceeded(new Response(null, { status: 303 }), form)).toBe(true);
		expect(await formActionSucceeded(new Response('<p>'), plain)).toBe(true);
		expect(await formActionSucceeded(new Response('{"type":"failure"}'), form)).toBe(false);
		expect(await formActionSucceeded(new Response('{"type":"success"}'), form)).toBe(true);
		expect(await formActionSucceeded(new Response('nope'), form)).toBe(false);
	});

	it('never fails a request when the database does', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = {
			prepare: () => {
				throw new Error('no table');
			}
		} as any;
		const entry = { actorLogin: 'a', action: 'x', summary: 's' };
		expect(await recordAudit(broken, entry)).toBe(false);
		expect(await recordAudit(undefined, entry)).toBe(false);
		// Reading is different: the owner must see that the log failed, not an empty one.
		await expect(listAudit(broken, { actor: 'a', action: 'x' })).rejects.toThrow('no table');
		await expect(listAuditActions(broken)).rejects.toThrow('no table');
		const response = await auditAround(event(broken), async () => new Response('ok'));
		expect(response.status).toBe(200);
	});
});

describe.skipIf(!sqliteAvailable)('audit rows', () => {
	const ok = async () => new Response('ok');

	it('records a successful admin change once, and nothing else', async () => {
		const db = createSqliteD1();
		await auditHandler({ event: event(db), resolve: ok });
		await auditAround(event(db), async () => new Response('no', { status: 403 }));
		await auditAround(event(db, { locals: {} }), ok);
		await auditAround(event(db, { locals: { user: { id: 'u', login: 'u' } } }), ok);
		await auditAround(event(db, { route: { id: '/api/cms/uploads' } }), ok);
		const rows = await listAudit(db);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			actor: 'owner',
			action: 'user.role_change',
			targetId: '7',
			detail: { isAdmin: true }
		});
		expect(toAuditEvent(rows[0]).target).toBe('user: 7');
		expect(await listAuditActions(db)).toEqual(['user.role_change']);
		expect(await pruneAudit(db, 1)).toBe(0);
	});

	it('the owner page lists and filters; others are refused', async () => {
		const db = createSqliteD1();
		await auditAround(event(db), ok);
		const owner = { user: { isOwner: true } };
		const data = (await load({
			locals: owner,
			platform: { env: { DB: db } },
			cookies: { get: () => undefined },
			url: new URL('https://x.test/admin/audit?action=user.role_change')
		} as any)) as any;
		expect(data.rows).toHaveLength(1);
		await expect(
			load({ locals: { user: {} }, url: new URL('https://x.test') } as any)
		).rejects.toMatchObject({ status: 403 });
		await expect(
			load({ locals: owner, url: new URL('https://x.test') } as any)
		).rejects.toMatchObject({ status: 503 });
	});
});

describe.skipIf(!sqliteAvailable)('audit edge cases', () => {
	it('fills gaps and survives bad stored detail', async () => {
		const db = createSqliteD1();
		expect(await recordAudit(db, { actorLogin: '', action: '', summary: '' })).toBe(true);
		await db.prepare("UPDATE admin_actions SET detail_json = '{'").run();
		const [row] = await listAudit(db, { limit: 0 });
		expect(row).toMatchObject({ actor: 'unknown', action: 'unknown', detail: undefined });
		expect(toAuditEvent(row)).toMatchObject({ target: undefined });
		expect(toAuditEvent({ ...row, targetType: 'user', detail: { a: 1 } }).target).toBe('user');
		expect(scrubDetail({ list: [null, true, () => 1, 'x'.repeat(300)] })).toContain('…');
		expect(await allowedBodyFields(json(null), ['a'])).toEqual({});
		await recordAudit(db, {
			actorId: null,
			actorLogin: 'a',
			action: 'x',
			targetType: 't',
			targetId: null,
			summary: 's'
		});
		await auditAround(
			event(db, {
				route: { id: '/api/reset' },
				request: new Request('https://x.test', { method: 'POST' }),
				locals: { user: { id: 'a', login: 'adm', isAdmin: true } }
			}),
			async () => new Response('ok')
		);
		expect(await listAudit(db)).toHaveLength(3);
	});
});
