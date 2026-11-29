# Local benchmark results

| Concurrent workers | Baseline errors | Pooled errors | Baseline p95 | Pooled p95 |
| --- | --- | --- | --- | --- |
| 1 | 0% | 0% | 41.51 ms | 8.61 ms |
| 10 | 0% | 0% | 98.41 ms | 27.77 ms |
| 25 | 0% | 0% | 317.79 ms | 80.73 ms |
| 50 | 0% | 0% | 467.77 ms | 113.28 ms |
| 100 | 0% | 0% | 1075.5 ms | 215.9 ms |
| 150 | 52.97% | 0% | 2015.7 ms | 285.37 ms |
| 200 | 95% | 0% | 2061.58 ms | 445.85 ms |
| 300 | 98.86% | 0% | 2075.25 ms | 630.49 ms |

Highest tested healthy stage: baseline 50 workers; pooled 300 workers. Healthy = <1% errors and successful-request p95 <1 second. Baseline first observed failures: 150 workers. These are sampled stages, not exact capacity boundaries.

Raw evidence: [baseline](baseline.json), [pooled](optimized.json), [initial exploratory run](baseline-initial.json). The initial run reused temporary names between stages after timeouts; the corrected comparison uses stage-specific names. The corrected baseline contains no such name-conflict errors.

Same Windows machine, Node v24.13.0, Intel(R) Core(TM) i5-9300H CPU @ 2.40GHz, 8 logical CPUs, 16 GiB RAM. PostgreSQL 16 in Docker Desktop (8.729 GiB engine memory), default max_connections=100. Other existing Penpot containers remained running and were not modified. API and load generator share the host. No browser test or Docker build ran during the corrected comparison runs.

Each run uses 1000 background rows plus 300 private worker rows, 25 excluded warm-up requests, 10-second stages, 2000ms client timeout and identical parameterized GraphQL operations. Background demo/test rows also exist; dataset UUIDs and run names differ. Baseline commit: ccf98f657d0927a31cd15e71e6e70ed7e093734c. Pooled commit: 947d1ffe8d9e1d1286733abd322a8ed07bea0b42. Pool size ten, observed as ten release-check connections during the pooled run. The baseline used a new connection per operation and emitted PostgreSQL code 53300 (too_many_connections); PostgreSQL logs independently recorded 'sorry, too many clients already'.

An exploratory baseline run was faster at low concurrency than the corrected run, demonstrating host variability. These short runs support a local comparison, not a statistical or production capacity guarantee. Failures count GraphQL errors, HTTP failures, network errors and client timeouts separately. Client timeouts are not proof of dropped requests; writes may still commit. Closed-loop workers have no think time; do not equate them with human users. Hosted tests require separate approval.

## Separate pooled boundary exploration

| Workers | Errors | All-response p95 | Healthy |
| --- | --- | --- | --- |
| 400 | 0% | 1021.89 ms | false |
| 600 | 0% | 1091.8 ms | false |
| 800 | 1.35% | 1762.31 ms | false |
| 1000 | 2.28% | 1982.53 ms | false |

The separate extension uses 1,000 background rows plus 1,000 private worker rows. It locates a remaining bottleneck; it is not the matched baseline comparison. The pooled version first misses the latency target at 400 workers and records failures at 800 in these sampled stages. API and generator share one machine, so this cannot separate server CPU, generator CPU, local networking, and database queue effects. No exact hosted ceiling is claimed.
