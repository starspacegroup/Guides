import { describe, expect, it } from 'vitest';
import ciWorkflowSource from '../../.github/workflows/ci.yml?raw';
import packageJsonSource from '../../package.json?raw';

// node:sqlite needs no flag from 22.13.0; the D1 tests skip without it.
const MINIMUM_NODE_VERSION = '22.13.0';

describe('Node version alignment', () => {
  it('declares the runtime floor in package metadata', () => {
    const packageJson = JSON.parse(packageJsonSource) as {
      engines?: { node?: string; };
    };

    expect(packageJson.engines?.node).toBe(`>=${MINIMUM_NODE_VERSION}`);
  });

  it('pins CI to a compatible Node version', () => {
    const nodeVersionMatch = ciWorkflowSource.match(/NODE_VERSION:\s*'([^']+)'/);

    expect(nodeVersionMatch?.[1]).toBe(MINIMUM_NODE_VERSION);
    expect(ciWorkflowSource).toMatch(
      /uses: actions\/setup-node@v4\s+with:\s+node-version: \$\{\{ env\.NODE_VERSION \}\}/
    );
  });
});