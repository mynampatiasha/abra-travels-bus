// ESLint 9 flat config. Same rule set as the old .eslintrc.json ("next/core-web-vitals");
// `next lint` was removed in Next 16, so `npm run lint` now runs the ESLint CLI directly.
import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';

export default defineConfig([
  ...nextVitals,
  globalIgnores(['.next/**', 'out/**', 'node_modules/**', 'test-results/**', 'playwright-report/**', 'next-env.d.ts']),
]);
