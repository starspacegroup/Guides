import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { maskEmail, maskGeneric, maskName } from '$lib/server/pii-mask';
import { allowedRedirectHosts, redirectLocation, validateRedirect } from '$lib/server/redirects';
import {
	createSecretBox,
	generateEncryptionKey,
	isSecretEnvelope,
	secretHint
} from '$lib/server/secret-box';

const HOSTS = allowedRedirectHosts('partner.example');
const ORIGIN = 'https://guides.starspace.group';

describe('redirects never leave the allowed hosts', () => {
	// Aimed at the ways out: schemes, protocol-relative forms, credentials, control characters.
	const piece = fc.constantFrom(
		'/',
		'//',
		'\\',
		'https:',
		'https://',
		'http://',
		'javascript:',
		'data:',
		'evil.example',
		'guides.starspace.group',
		'partner.example',
		'@',
		'.',
		':',
		'?',
		'#',
		'%2f',
		'\t',
		'\n',
		' ',
		'a'
	);
	const hostile = fc.oneof(
		fc.array(piece, { maxLength: 8 }).map((parts) => parts.join('')),
		fc.webUrl(),
		fc.string()
	);

	it('whatever the target says', () => {
		fc.assert(
			fc.property(hostile, fc.constantFrom(301, 302, 307, 308), (toPath, status) => {
				const checked = validateRedirect({ fromPath: '/old', toPath, status }, HOSTS);
				if (!checked.ok) return;
				const location = redirectLocation(
					{ id: 1, hits: 0, createdAt: '', ...checked.value },
					new URL(`${ORIGIN}/old`),
					HOSTS
				);
				if (location === null) return;
				const url = new URL(location);
				expect(url.protocol).toBe('https:');
				expect(HOSTS.has(url.hostname)).toBe(true);
				expect(url.username + url.password).toBe('');
			}),
			{ numRuns: 2000 }
		);
	});

	it('and an accepted one never points at itself', () => {
		const path = fc.stringMatching(/^\/[a-z]{1,3}\/{0,2}$/);
		fc.assert(
			fc.property(path, path, (fromPath, toPath) => {
				const checked = validateRedirect({ fromPath, toPath, status: 301 }, HOSTS);
				if (checked.ok) {
					expect(checked.value.toPath.replace(/\/+$/, '')).not.toBe(checked.value.fromPath);
				}
			})
		);
	});
});

describe('masking', () => {
	const word = fc.stringMatching(/^[A-Za-z]{2,12}$/);

	it('keeps at most the first letter of each part of a name', () => {
		fc.assert(
			fc.property(fc.array(word, { minLength: 1, maxLength: 4 }), (words) => {
				expect(maskName(words.join(' '))).toBe(
					words.map((w) => w[0] + '*'.repeat(w.length - 1)).join(' ')
				);
			})
		);
	});

	it('keeps the first letter and the domain of an address', () => {
		fc.assert(
			fc.property(word, fc.domain(), (local, domain) => {
				const masked = maskEmail(`${local}@${domain}`);
				// The local part only: a domain can hold the same letters by chance.
				expect(masked.split('@')[0]).not.toContain(local);
				expect(masked).toMatch(/^.\*{2,}@/);
				expect(masked.endsWith(`@${domain}`)).toBe(true);
			})
		);
	});

	it('hides something of every value, at any length', () => {
		fc.assert(
			fc.property(fc.stringMatching(/^[a-z0-9-]{1,30}$/), (value) => {
				for (const mask of [maskName, maskEmail, maskGeneric]) {
					expect(mask(value)).toContain('*');
					expect(mask(value)).not.toBe(value);
				}
			})
		);
	});
});

describe('the secret box', () => {
	const box = createSecretBox(generateEncryptionKey());
	const text = fc.string({ unit: 'binary', maxLength: 200 });

	it('opens what it sealed, and never shows it', async () => {
		await fc.assert(
			fc.asyncProperty(text, fc.string(), fc.string(), async (secret, purpose, id) => {
				const sealed = await box.seal(secret, purpose, id);
				expect(isSecretEnvelope(sealed)).toBe(true);
				expect(await box.open(sealed, purpose, id)).toEqual({ plaintext: secret, rotated: false });
				expect(await box.seal(secret, purpose, id)).not.toBe(sealed);
			}),
			{ numRuns: 50 }
		);
	});

	it('refuses another record, another key and any changed character', async () => {
		const other = createSecretBox(generateEncryptionKey());
		await fc.assert(
			fc.asyncProperty(text, fc.nat(), async (secret, at) => {
				const sealed = await box.seal(secret, 'ai-key', 'one');
				await expect(box.open(sealed, 'ai-key', 'two')).rejects.toThrow();
				await expect(box.open(sealed, 'auth-config', 'one')).rejects.toThrow();
				await expect(other.open(sealed, 'ai-key', 'one')).rejects.toThrow();
				// Not the last character: its spare bits do not change the decoded bytes.
				const index = 3 + (at % (sealed.length - 4));
				if (sealed[index] === '.') return;
				const changed = sealed[index] === 'A' ? 'B' : 'A';
				const tampered = sealed.slice(0, index) + changed + sealed.slice(index + 1);
				await expect(box.open(tampered, 'ai-key', 'one')).rejects.toThrow();
			}),
			{ numRuns: 50 }
		);
	});

	it('rotation keeps old values readable and says to seal them again', async () => {
		await fc.assert(
			fc.asyncProperty(text, async (secret) => {
				const [oldKey, newKey] = [generateEncryptionKey(), generateEncryptionKey()];
				const sealed = await createSecretBox(oldKey).seal(secret, 'p', 'r');
				expect(await createSecretBox(newKey, [oldKey]).open(sealed, 'p', 'r')).toEqual({
					plaintext: secret,
					rotated: true
				});
			}),
			{ numRuns: 25 }
		);
	});

	it('a hint is four characters of a long secret, or nothing', () => {
		fc.assert(
			fc.property(fc.string({ maxLength: 40 }), (secret) => {
				expect(secretHint(secret)).toBe(secret.length >= 12 ? secret.slice(-4) : null);
			})
		);
	});
});
