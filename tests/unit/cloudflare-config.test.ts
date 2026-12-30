import { describe, expect, it } from 'vitest';
import wranglerConfig from '../../wrangler.toml?raw';

describe('Cloudflare Pages configuration', () => {
  it('enables nodejs_compat for the generated worker bundle', () => {
    expect(wranglerConfig).toMatch(/compatibility_flags\s*=\s*\[(?:.|\r?\n)*"nodejs_compat"(?:.|\r?\n)*\]/);
  });

  it('does not require an unused R2 bucket binding at deploy time', () => {
    expect(wranglerConfig).not.toMatch(/\[\[r2_buckets\]\]/);
    expect(wranglerConfig).not.toMatch(/bucket_name\s*=\s*"guides-files"/);
  });
});

// Pages uses production bindings for previews unless env.preview overrides them;
// preview_database_id and preview_id are read only by wrangler dev.
describe('Pages preview deployments', () => {
  const [production, preview = ''] = wranglerConfig.split(/^\[env\.preview\.vars\]$/m);
  const value = (text: string, key: string) =>
    text.match(new RegExp(`^${key}\\s*=\\s*"([^"]+)"`, 'm'))?.[1];

  it('binds the preview database and namespace, not the production ones', () => {
    expect(value(preview, 'database_name')).toBe('guides-db-preview');
    expect(value(preview, 'database_id')).toBe(value(production, 'preview_database_id'));
    expect(value(preview, 'id')).toBe(value(production, 'preview_id'));
    expect(value(preview, 'database_id')).not.toBe(value(production, 'database_id'));
    expect(value(preview, 'id')).not.toBe(value(production, 'id'));
  });

  it('repeats every binding, because none of them is inherited', () => {
    const tables = (text: string) =>
      [...text.matchAll(/^\[\[(?:env\.preview\.)?([a-z0-9_.]+)\]\]$/gm)].map((m) => m[1]).sort();
    expect(tables(preview)).toEqual(tables(production));
  });
});
