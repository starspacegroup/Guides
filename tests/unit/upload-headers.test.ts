import { describe, expect, it, vi } from 'vitest';
import { GET } from '../../src/routes/api/cms/uploads/[...key]/+server';

describe('uploaded media', () => {
	it('is served sandboxed, so an SVG cannot script the site', async () => {
		const bucket = {
			get: vi.fn().mockResolvedValue({
				body: {},
				httpMetadata: { contentType: 'image/svg+xml' },
				arrayBuffer: async () => new ArrayBuffer(0)
			})
		};
		const response = await GET({
			platform: { env: { MEDIA_BUCKET: bucket } },
			params: { key: 'a.svg' }
		} as any);
		expect(response.headers.get('content-security-policy')).toContain('sandbox');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
	});
});
