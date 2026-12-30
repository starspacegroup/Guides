/**
 * Where the encryption key comes from, and the helpers every secret-bearing KV
 * record goes through (AI provider keys, OAuth client secrets).
 *
 * The only key source is `ENCRYPTION_KEY` (a secret). Without it, or with a
 * malformed one, nothing is written: sealing throws, and `rethrowSecretError`
 * turns that into a 503 that names the setting. Values saved in plaintext by an
 * older version still read, and are sealed on the first read with a key.
 *
 * NebulaKit also generates a key and keeps it in KV; Guides does not, because KV
 * is eventually consistent: two locations can each mint a key, one overwrites
 * the other, and secrets sealed with the first are lost.
 */
import { error } from '@sveltejs/kit';
import {
	SecretBoxError,
	createSecretBox,
	isSecretEnvelope,
	secretHint,
	type SecretBox
} from './secret-box';

export const AI_KEY_PURPOSE = 'ai-key';
export const AUTH_CONFIG_PURPOSE = 'auth-config';

export type SecretStatus = 'ok' | 'legacy' | 'undecryptable' | 'missing';

export interface EncryptionStatus {
	/** `operator`: ENCRYPTION_KEY set. `none`: new secrets are refused. */
	mode: 'operator' | 'none';
	previousKeys: number;
}

function splitPrevious(raw: string | undefined): string[] {
	return (raw ?? '')
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean);
}

/** The box for this deployment, or null when `ENCRYPTION_KEY` is not set. */
export async function getSecretBox(platform: App.Platform | undefined): Promise<SecretBox | null> {
	const env = platform?.env;
	if (!env) throw new SecretBoxError('invalid-key', 'Platform environment is not available.');
	const operatorKey = env.ENCRYPTION_KEY?.trim();
	if (!operatorKey) return null;
	return createSecretBox(operatorKey, splitPrevious(env.ENCRYPTION_KEY_PREVIOUS));
}

export async function getEncryptionStatus(
	platform: App.Platform | undefined
): Promise<EncryptionStatus> {
	const env = platform?.env;
	const previousKeys = splitPrevious(env?.ENCRYPTION_KEY_PREVIOUS).length;
	return { mode: env?.ENCRYPTION_KEY?.trim() ? 'operator' : 'none', previousKeys };
}

/** Seal a new secret with the current key. Throws when there is no usable key: never plaintext. */
export async function sealSecret(
	platform: App.Platform | undefined,
	purpose: string,
	recordId: string,
	plaintext: string
): Promise<string> {
	const box = await getSecretBox(platform);
	if (!box) {
		throw new SecretBoxError(
			'missing-key',
			'ENCRYPTION_KEY is not set. Generate one with: openssl rand -base64 32'
		);
	}
	return box.seal(plaintext, purpose, recordId);
}

/** For a route's catch block: a key problem becomes a 503 that says what to fix. */
export function rethrowSecretError(err: unknown): void {
	if (!(err instanceof SecretBoxError)) return;
	const detail = err.message.replace(/^Encryption key/, 'ENCRYPTION_KEY');
	throw error(503, `The secret was not saved. ${detail}`);
}

export interface RevealedSecret {
	value: string | null;
	status: SecretStatus;
	/** The stored form should be rewritten (legacy plaintext, or sealed with an old key). */
	rewrite: boolean;
}

/** Turn a stored field value into plaintext. Never throws for bad data. */
export async function revealSecret(
	platform: App.Platform | undefined,
	purpose: string,
	recordId: string,
	stored: unknown
): Promise<RevealedSecret> {
	if (typeof stored !== 'string' || stored === '') {
		return { value: null, status: 'missing', rewrite: false };
	}
	if (!isSecretEnvelope(stored)) {
		// Saved by a version that predated encryption.
		return {
			value: stored,
			status: 'legacy',
			rewrite: Boolean(platform?.env?.ENCRYPTION_KEY?.trim())
		};
	}
	try {
		const box = await getSecretBox(platform);
		if (!box) throw new SecretBoxError('invalid-key', 'No encryption key is configured.');
		const opened = await box.open(stored, purpose, recordId);
		return { value: opened.plaintext, status: 'ok', rewrite: opened.rotated };
	} catch (err) {
		const reason = err instanceof SecretBoxError ? err.message : 'unexpected error';
		console.error(`Stored secret ${purpose}:${recordId} is unreadable: ${reason}`);
		return { value: null, status: 'undecryptable', rewrite: false };
	}
}

export interface SecretField {
	/** Property holding the secret (`apiKey`, `clientSecret`). */
	field: string;
	/** Property that carries the last four characters for display. */
	hintField: string;
	purpose: string;
	recordId: string;
}

type Rec = Record<string, unknown>;

/** Replace the field with a sealed envelope (and refresh its display hint). */
export async function sealRecordSecret<T extends Rec>(
	platform: App.Platform | undefined,
	record: T,
	spec: SecretField,
	plaintext: string
): Promise<T> {
	return {
		...record,
		[spec.field]: await sealSecret(platform, spec.purpose, spec.recordId, plaintext),
		[spec.hintField]: secretHint(plaintext)
	};
}

/**
 * Make sure a record about to be written holds no plaintext secret. A value that
 * is already an envelope is kept as is, so metadata-only updates (toggle, rename)
 * work even when the key is unavailable and never drop the stored secret.
 */
export async function ensureRecordSealed<T extends Rec>(
	platform: App.Platform | undefined,
	record: T,
	spec: SecretField
): Promise<T> {
	const current = record[spec.field];
	if (typeof current !== 'string' || current === '' || isSecretEnvelope(current)) return record;
	return sealRecordSecret(platform, record, spec, current);
}

/**
 * Drop the secret from a record that is about to leave the server. What stays is whether one is
 * stored, and its last four characters (null when unknown or when the secret is short).
 */
export function redactRecord(record: Rec, spec: SecretField): Rec {
	const { [spec.field]: stored, [spec.hintField]: hint, ...rest } = record;
	const legacy = typeof stored === 'string' && !isSecretEnvelope(stored) ? stored : '';
	return {
		...rest,
		[`${spec.field}Configured`]: typeof stored === 'string' && stored !== '',
		[spec.hintField]: typeof hint === 'string' ? hint : legacy ? secretHint(legacy) : null
	};
}

/**
 * Read a KV record and return it with the secret decrypted, in memory only.
 * Legacy plaintext and old-key ciphertext are rewritten in place, best effort:
 * a failed rewrite never fails the read.
 */
export async function readRecordWithSecret<T extends Rec>(
	platform: App.Platform | undefined,
	kvKey: string,
	spec: SecretField
): Promise<{ record: T; status: SecretStatus } | null> {
	const raw = await platform?.env?.KV?.get(kvKey);
	if (!raw) return null;
	const stored = JSON.parse(raw) as T;
	const revealed = await revealSecret(platform, spec.purpose, spec.recordId, stored[spec.field]);

	if (revealed.rewrite && revealed.value !== null) {
		try {
			const sealed = await sealRecordSecret(platform, stored, spec, revealed.value);
			await platform!.env.KV.put(kvKey, JSON.stringify(sealed));
		} catch (err) {
			console.error(`Could not re-encrypt ${kvKey}; it will be retried on next read.`, err);
		}
	}

	const hint = stored[spec.hintField] ?? (revealed.value ? secretHint(revealed.value) : null);
	return {
		record: { ...stored, [spec.field]: revealed.value ?? undefined, [spec.hintField]: hint },
		status: revealed.status
	};
}

export function aiKeySpec(id: string): SecretField {
	return { field: 'apiKey', hintField: 'apiKeyLast4', purpose: AI_KEY_PURPOSE, recordId: id };
}

export function authConfigSpec(provider: string): SecretField {
	return {
		field: 'clientSecret',
		hintField: 'clientSecretLast4',
		purpose: AUTH_CONFIG_PURPOSE,
		recordId: provider
	};
}
