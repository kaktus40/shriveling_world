// Benchmark parity — migrated to browser-native route: /benchmarks/parity
// Launch with: npm run benchmark:parity
// This spec is kept as a reference; actual execution is done via Vite dev server.
import { test } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

test.skip(true, 'Benchmark parity runs via Vite dev server at /benchmarks/parity');
