/**
 * Tests for admin page server load functions
 * These test the +page.server.ts files for admin pages
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const locals = { user: { id: 'o', isOwner: true, isAdmin: true } };

// Mock types for PageServerLoad
interface MockLoadEvent {
	fetch: ReturnType<typeof vi.fn>;
}

describe('Admin AI Keys Page Server', () => {
	let mockFetch: ReturnType<typeof vi.fn>;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let load: any;

	beforeEach(async () => {
		vi.resetModules();
		mockFetch = vi.fn();

		// Dynamic import to get fresh module
		const module = await import('../../src/routes/admin/ai-keys/+page.server');
		load = module.load;
	});

	it('should return keys when fetch is successful', async () => {
		const mockKeys = [
			{ id: '1', name: 'OpenAI Key', provider: 'openai' },
			{ id: '2', name: 'Anthropic Key', provider: 'anthropic' }
		];

		mockFetch.mockResolvedValue({
			ok: true,
			json: async () => ({ keys: mockKeys })
		});

		const result = await load({ locals, fetch: mockFetch });

		expect(result.keys).toEqual(mockKeys);
		expect(mockFetch).toHaveBeenCalledWith('/api/admin/ai-keys');
	});

	it('never shows a failure as an empty list', async () => {
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const event = { locals, fetch: mockFetch, cookies: { get: vi.fn() } };
		mockFetch.mockResolvedValueOnce({
			ok: false,
			status: 503,
			json: async () => ({ message: 'Database down' })
		});
		await expect(load(event)).rejects.toMatchObject({
			status: 503,
			body: { message: 'Could not load the keys: Database down' }
		});
		mockFetch.mockRejectedValueOnce(new Error('Network error'));
		await expect(load(event)).rejects.toMatchObject({ status: 502 });
		consoleSpy.mockRestore();
	});

	it('should return empty array when response has no keys property', async () => {
		mockFetch.mockResolvedValue({
			ok: true,
			json: async () => ({})
		});

		const result = await load({ locals, fetch: mockFetch });

		expect(result.keys).toEqual([]);
	});
});

describe('Admin Auth Keys Page Server', () => {
	let mockFetch: ReturnType<typeof vi.fn>;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let load: any;

	beforeEach(async () => {
		vi.resetModules();
		mockFetch = vi.fn();

		const module = await import('../../src/routes/admin/auth-keys/+page.server');
		load = module.load;
	});

	it('should return keys when fetch is successful', async () => {
		const mockKeys = [
			{ id: '1', name: 'github_client_id', value: 'abc123' },
			{ id: '2', name: 'github_client_secret', value: 'secret' }
		];

		mockFetch.mockResolvedValue({
			ok: true,
			json: async () => ({ keys: mockKeys })
		});

		const result = await load({ locals, fetch: mockFetch });

		expect(result.keys).toEqual(mockKeys);
		expect(mockFetch).toHaveBeenCalledWith('/api/admin/auth-keys');
	});

	it('never shows a failure as an empty list', async () => {
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const event = { locals, fetch: mockFetch, cookies: { get: vi.fn() } };
		mockFetch.mockResolvedValueOnce({
			ok: false,
			status: 503,
			json: async () => ({ message: 'Database down' })
		});
		await expect(load(event)).rejects.toMatchObject({
			status: 503,
			body: { message: 'Could not load the keys: Database down' }
		});
		mockFetch.mockRejectedValueOnce(new Error('Network error'));
		await expect(load(event)).rejects.toMatchObject({ status: 502 });
		consoleSpy.mockRestore();
	});

	it('should return empty array when response has no keys property', async () => {
		mockFetch.mockResolvedValue({
			ok: true,
			json: async () => ({})
		});

		const result = await load({ locals, fetch: mockFetch });

		expect(result.keys).toEqual([]);
	});
});

describe('Admin Users Page Server', () => {
	let mockFetch: ReturnType<typeof vi.fn>;
	let mockCookies: { get: ReturnType<typeof vi.fn> };
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let load: any;

	beforeEach(async () => {
		vi.resetModules();
		mockFetch = vi.fn();
		mockCookies = { get: vi.fn().mockReturnValue(undefined) };

		const module = await import('../../src/routes/admin/users/+page.server');
		load = module.load;
	});

	it('should return users when fetch is successful', async () => {
		const mockUsers = [
			{ id: '1', name: 'Admin User', role: 'admin' },
			{ id: '2', name: 'Regular User', role: 'user' }
		];

		mockFetch.mockResolvedValue({
			ok: true,
			json: async () => ({ users: mockUsers })
		});

		const result = await load({ locals, fetch: mockFetch, cookies: mockCookies });

		expect(result.users).toEqual(mockUsers);
		expect(mockFetch).toHaveBeenCalledWith('/api/admin/users');
	});

	it('never shows a failure as an empty list', async () => {
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const event = { locals, fetch: mockFetch, cookies: { get: vi.fn() } };
		mockFetch.mockResolvedValueOnce({
			ok: false,
			status: 503,
			json: async () => ({ message: 'Database down' })
		});
		await expect(load(event)).rejects.toMatchObject({
			status: 503,
			body: { message: 'Could not load the users: Database down' }
		});
		mockFetch.mockRejectedValueOnce(new Error('Network error'));
		await expect(load(event)).rejects.toMatchObject({ status: 502 });
		consoleSpy.mockRestore();
	});

	it('should return empty array when response has no users property', async () => {
		mockFetch.mockResolvedValue({
			ok: true,
			json: async () => ({})
		});

		const result = await load({ locals, fetch: mockFetch, cookies: mockCookies });

		expect(result.users).toEqual([]);
	});
});
