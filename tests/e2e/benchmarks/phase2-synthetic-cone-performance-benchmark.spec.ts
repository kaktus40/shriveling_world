// Benchmark performance — migrated to browser-native route: /benchmarks/performance
// Launch with: npm run benchmark:performance
// This spec is kept as a reference; actual execution is done via Vite dev server.
import { test } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

test.skip(true, 'Benchmark performance runs via Vite dev server at /benchmarks/performance');
