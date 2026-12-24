# Midnight Private Credit + Lending

Prove you're creditworthy on Midnight without revealing your score or history —
then borrow on that reputation: better credit tier = higher LTV, lower rate, and a
capped undercollateralized credit line. Kaskad-style pooled lending markets with a
private credit layer on top.

**Demo/testnet only. Mock protocol histories, mock prices, no real funds.**

## What this is (and where it came from)

Balor's original repos:

- `Balor44/private-credit-score` — Compact contract proving `score >= threshold`
  with a private witness; only the boolean is disclosed. Compiled + tested on local
  devnet; Preprod blocked by a wallet dust-sync SDK issue. Score was mocked (`750`),
  `.compact` source and `managed/` artifacts were not in the repo (only in README).
- `Balor44/private-credit-score-frontend` — React/Vite + Lace connect, deploy/call
  the contract on Preprod, show the boolean. No lending, no score model, no demo mode.

This folder finishes and links both ideas, and adds the lending layer:

| Piece | File |
|---|---|
| Credit scoring, tiers, terms, selective disclosure, lending market (executable spec) | `src/core.js` |
| Tests (25) | `tests/core.test.js` |
| Compact credit-score circuit v2 (score computed in-circuit, verdict+tier disclosed, nullifier anti-replay) | `contracts/credit-score.compact` |
| Compact lending design contract (tier terms, capacity check) | `contracts/lending.compact` |
| Frontend (demo personas, score gauge, proof demo, markets, position health, risk lab) | `public/index.html` |
| Architecture, honest limitations, deployment roadmap | `ARCHITECTURE.md` |

## Run it

```bash
npm test          # 25 unit tests: scoring, tiers, disclosure, lending, liquidation
npm start         # http://localhost:4173 — click through the demo
```

Zero dependencies. Node 20+.

## Design

Frontend restyled to Balor's original design (private-credit-score-frontend):
bg `#0b0e1a`, surface `#141826`, text `#e8e6f0`, muted `#8b8fa3`, accent violet
`#7c5cff`, verified mint `#38e5c0`, Inter, mono uppercase eyebrow ("Built on
Midnight"), centered intro, single-card layout, mono inputs, accent button with
dark text. New cross-chain/lending views expand that identity, not replace it.

## Cross-chain credit (v2)

Link wallets across chains by signing a challenge on each (EIP-191 EVM, ed25519
Solana/Stellar/Cardano, Midnight wallet); only linked wallets count, duplicates
count once, addresses stay private (commitment only on Midnight). Adapters
normalize history per chain/protocol. Demo adapters are mock/seeded; each names
its real data source:

| Chain / protocol | Real source | Key |
|---|---|---|
| Aave V3 (Eth+L2s) | The Graph subgraphs: positions, borrows, repays, liquidationCalls; Aave V4 API | Free Graph key (100k/mo); V4 API no key |
| Morpho Blue/Vaults | Public Read API `api.morpho.org/v0/blue/users/{addr}/positions` (`active_only=false` = exited too) | No key |
| Compound V3 / Spark | Subgraphs / Comet + Aave-fork schemas, Absorb events | Free Graph key / RPC |
| Kamino / MarginFi / Solend (Solana) | RPC obligation/margin accounts; Helius tx history for liquidations | Public RPC; Helius free key for history |
| Blend v2 (Stellar) | Soroban RPC state + Horizon events; Hubble BigQuery/Goldsky for history | Public RPC |
| Liqwid/Lenfi (Cardano) | Blockfrost/Koios/db-sync decoding loan UTxOs | Blockfrost free key / Koios |
| Kaskad (Igra/Robinhood) | Kaskad subgraph history (liquidations, user txs) via open MCP/read surface | No key per docs |
| Midnight native | Midnight indexer + Compact public state; shielded inputs proven in-circuit | Public indexer |

Score v2 (300–850) richer factors: on-time repayment 200, repayment streak 40,
volume 90 (**per-chain capped** — wash-borrowing one market can't farm it),
wallet age 70, chain+protocol diversity 60, supply 50, stablecoin supply 30,
staking+governance 30, health-factor discipline 40, balance stability 30;
minus high-utilization risk, recency-weighted liquidations (−55 × decay),
defaults −90, late −15, and **snapshot freshness decay** (stale data earns less).
Try Bola: linking her Solana wallet lifts her C → B live in the demo.

| Tier | Score | LTV bonus | Rate discount | Credit line (undercollateralized) |
|---|---|---|---|---|
| A | ≥750 | +15% | −30% | $500 |
| B | ≥680 | +10% | −20% | $250 |
| C | ≥600 | +5% | −10% | $100 |
| D | ≥500 | base | base | $0 |
| E / Unrated | <500 / none | −10% / base | +10% / base | $0 |

Borrow capacity = collateral × (asset LTV + tier bonus) + credit line.
Health factor < 1 → partial liquidation (50% close factor, 5% bonus), Kaskad-style.
Rates follow a kink utilization curve (base 2%, kink 80%, slopes 8%/60%, 10% reserve).

## Honest status (Dec 2026)

- Midnight mainnet is live (Mar 2026); all public networks run Ledger 9 since
  Nov 2026. Current stack: Compact toolchain 0.37.0, Midnight.js 6.0.0,
  proof server 9.0.2, Lace wallet. Balor's repos pin Midnight.js 4.1.1 (Ledger 8
  era) — they need the upgrade + recompile before they can transact on Preprod again.
- There is **no established lending protocol on Midnight** with readable borrower
  history yet (ecosystem: LunarSwap DEX, Hydra Stake, Brick Towers RWA, demos).
  "Credit across all DeFi protocols on Midnight" therefore ships as an **adapter
  interface + labelled mock adapters** with seeded histories. Real protocols plug
  into the same interface; nothing here fakes a live integration.
  (Morpho "Midnight" is an unrelated EVM fixed-rate product — not Midnight Network.)
- Compact compile was attempted; the toolchain compiler download was DNS-blocked
  in the build environment (`compact update 0.37.0` → DNS error; `compact compile`
  → "No default compiler set"). Contracts are source-complete design, uncompiled.
- The JS commitment/nullifier is a demo hash, **not ZK**. Real privacy = Compact
  circuit + local proof server.
