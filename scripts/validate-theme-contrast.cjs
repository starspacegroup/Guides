/**
 * Theme Contrast Validation Script
 * Validates that all theme colors meet WCAG AA standards
 * Run via: bun run validate:contrast (bun, because it requires a .ts file)
 */

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { validateThemeContrast } = require('../src/lib/utils/contrast.ts');
const { parseThemes } = require('./theme-css.cjs');

if (process.argv.length > 2) {
  console.error('usage: bun scripts/validate-theme-contrast.cjs');
  process.exit(2);
}

const themes = parseThemes(readFileSync(join(__dirname, '../src/app.css'), 'utf8'));

let hasErrors = false;

console.log('🎨 Validating theme contrast ratios...\n');

for (const [themeName, themeColors] of Object.entries(themes)) {
  console.log(`\n📋 ${themeName.toUpperCase()} THEME:`);
  console.log('─'.repeat(50));

  const result = validateThemeContrast(themeColors, themeName);

  result.checks.forEach((check) => {
    const icon = check.passes ? '✓' : '✗';
    const status = check.passes ? 'PASS' : 'FAIL';
    const color = check.passes ? '\x1b[32m' : '\x1b[31m';
    const reset = '\x1b[0m';

    console.log(
      `  ${color}${icon} ${status}${reset} ${check.pair.padEnd(25)} ${check.ratio.toFixed(2)}:1`
    );

    if (!check.passes) {
      console.log(`         ${check.message}`);
    }
  });

  if (result.isValid) {
    console.log(`\n  ✅ ${themeName} theme passes WCAG AA standards`);
  } else {
    console.log(`\n  ❌ ${themeName} theme has ${result.failedChecks.length} contrast issue(s)`);
    hasErrors = true;
  }
}

console.log('\n' + '─'.repeat(50));

if (hasErrors) {
  console.error(
    '\n❌ Theme contrast validation FAILED. Please fix the issues above.\n'
  );
  console.error('💡 Tips:');
  console.error('  - Text colors need 4.5:1 contrast ratio (WCAG AA)');
  console.error('  - Large text (18pt+) needs 3:1 contrast ratio');
  console.error('  - Use darker colors for better accessibility');
  console.error('  - Test your colors at https://contrast-ratio.com\n');
  process.exit(1);
} else {
  console.log('\n✅ All themes meet WCAG AA contrast standards!\n');
  process.exit(0);
}
