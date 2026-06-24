# Playwright Benchmarks

This folder stores Playwright benchmark tests and generated analysis reports.

The interactive analysis page lives at `/benchmark` in the app and lets you
pick one or more datasets before running the benchmark and inspecting the
charts. It keeps a local history in the browser and can import JSON reports
from Playwright or from a previous `/benchmark` export.

Generated files:

- `benchmark/reports/app-profile-benchmark.latest.json`
- `benchmark/reports/app-profile-benchmark.latest.md`
- `benchmark/reports/app-profile-benchmark.latest.html`

The benchmark suite measures the larger `World_1M` dataset flow in `app`
across the browser-facing compute profiles and records:

- route warm-up time;
- dataset load time;
- year replay time;
- projection replay time;
- country replay count sanity checks.

The HTML report is the recommended entry point for analysis because it groups
the results by profile, compares step timings, and can be opened directly from
the `benchmark/reports` folder.
