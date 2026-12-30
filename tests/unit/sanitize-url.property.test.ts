import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { sanitizeCmsUrl } from '$lib/cms/sanitize';

const BASE = new URL('https://guides.starspace.group/page');

// Aimed at the ways out: schemes, entities that spell them, protocol-relative forms, controls.
const piece = fc.constantFrom(
	'/',
	'\\',
	'.',
	'..',
	':',
	'#',
	'?',
	'javascript',
	'JavaScript:',
	'data:',
	'vbscript:',
	'https:',
	'http://',
	'mailto:',
	'tel:',
	'evil.example',
	'&colon;',
	'&tab;',
	'&newline;',
	'&amp;',
	'&#58;',
	'&#x6A;',
	'&#9;',
	'&#47;',
	'&#99999999;',
	'&#x110000;',
	' ',
	'\t',
	'\n',
	'\u0000',
	'\u00a0',
	'\u2028',
	'a'
);
const hostile = fc.oneof(
	fc.array(piece, { maxLength: 8 }).map((parts) => parts.join('')),
	fc.webUrl(),
	fc.string({ unit: 'binary' })
);
const runs = { numRuns: 3000 };

describe('sanitizeCmsUrl', () => {
	it('never throws, whatever was typed', () => {
		fc.assert(
			fc.property(hostile, fc.boolean(), (raw, image) => {
				expect(() => sanitizeCmsUrl(raw, image)).not.toThrow();
			}),
			runs
		);
	});

	it('never lets through a scheme outside the list, as a browser reads it', () => {
		fc.assert(
			fc.property(hostile, fc.boolean(), (raw, image) => {
				const url = sanitizeCmsUrl(raw, image);
				if (url === null) return;
				let protocol: string;
				try {
					protocol = new URL(url, BASE).protocol;
				} catch {
					return; // not a URL to a browser either, so it leads nowhere
				}
				expect(image ? ['http:', 'https:'] : ['http:', 'https:', 'mailto:', 'tel:']).toContain(
					protocol
				);
			}),
			runs
		);
	});

	it('never turns a relative path into another host', () => {
		fc.assert(
			fc.property(hostile, (raw) => {
				const url = sanitizeCmsUrl(raw);
				if (url === null || !/^[/#.]/.test(url)) return;
				expect(new URL(url, BASE).host).toBe(BASE.host);
			}),
			runs
		);
	});

	it('leaves an ordinary web address unchanged', () => {
		fc.assert(
			fc.property(
				fc.webUrl().filter((url) => !url.includes('&')),
				(url) => {
					expect(sanitizeCmsUrl(url)).toBe(url);
				}
			)
		);
	});

	it('reads an impossible character reference as a browser does, instead of throwing', () => {
		expect(sanitizeCmsUrl('&#99999999;')).toBeNull();
		expect(sanitizeCmsUrl('/a&#x110000;')).toBe('/a\ufffd');
	});
});
