# Architecture

## Layers

1. **Cross-chain adapters** (`CROSSCHAIN_ADAPTERS` in `src/core.js`): each
   chain/protocol adapter `fetchHistory(address) -> NormalizedHistory` (loans,
   on-time, streak, liquidations + recency, volumes, utilization, health-factor
   avg/worst, stablecoin supply, staking, governance, balance stability, wallet
   age, snapshot age). Today: 11 labelled mock adapters with seeded detailed
   histories. Real sources (verified Dec 2026): Morpho public Read API needs no
   key and returns active+exited positions across chains
   (https://docs.morpho.org/developers/agents/get-started/ ·
   https://docs.morpho.org/developers/api/migrate-from-graphql/); Aave V3 history
   via The Graph subgraphs (free key, 100k queries/mo) incl. liquidationCalls,
   Aave V4 API keyless; Compound/Spark same subgraph pattern; Solana lending
   (Kamino KLend2g3…, MarginFi MFv2hWf…, Solend So1endD…) via RPC obligation
   accounts + Helius history (Kamino liquidations are log-reconstructable);
   Blend via Soroban RPC + Horizon, history via Hubble/Goldsky (Stellar lending
   publishes no history API); Cardano Liqwid/Lenfi via Blockfrost/Koios UTxO
   decoding; Kaskad subgraph history via its open MCP surface
   (https://www.kaskad.app/agents). Midnight native via indexer + in-circuit
   shielded inputs (no established Midnight lending history exists yet).
   **Identity linking:** user signs a challenge per wallet (EIP-191/712,
   ed25519); only a commitment to the linked set is recorded on Midnight, so
   cross-chain addresses are never publicly linked. Unlinked wallets excluded;
   same wallet/protocol deduped (anti-sybil). **Anti-wash:** per-chain volume
   caps + log scaling, balance-stability and streak factors, freshness decay.
   **Trust model, weakest→strongest:** (a) trusted indexer signed snapshots
   (demo attestation seam in core.js); (b) zkTLS proofs over API responses;
   (c) ZK coprocessors proving historical chain state — Axiom (Ethereum storage/
   receipts), Brevis (cross-chain EVM data + custom compute, incl. ZK credit
   scoring use case) (https://www.blokz.dev/articles/verifiable-read-zk-coprocessors/ ·
   https://www.spaceandtime.io/blog/best-zk-coprocessors-and-verifiable-compute-layers);
   (d) light-client/header proofs per chain. None verify natively inside
   Compact today, so production path is: coprocessor/attester verifies history
   → signs snapshot root → Compact circuit checks attester signature/commitment
   + freshness epoch, scores privately, discloses tier only.
2. **Credit circuit** (`contracts/credit-score.compact`): private witness inputs →
   score computed in-circuit → disclose only `score >= threshold` + tier band,
   recorded against a **nullifier** `hash(secret, epoch, verifier)` so one proof
   cannot be replayed across verifiers/epochs (anti-sybil/replay). This extends
   Balor's original witness+disclose pattern from a mocked score to a real formula.
3. **Lending pools** (`contracts/lending.compact` design + `src/core.js` executable
   spec): Kaskad-style per-asset pools — supply/borrow/repay/withdraw, kink
   utilization rates, health factor, partial liquidations (50% close, 5% bonus).
   Credit layer: tier band adjusts LTV (+15/10/5%), borrow rate (−30/20/10%), and
   grants a capped undercollateralized line ($500/250/100). Production risk limit:
   total credit-line exposure capped at a tranche % of pool supply (5% in model),
   plus per-tier caps and a bad-debt reserve from the 10% reserve factor.
4. **Frontend** (`public/index.html`): demo mode fully functional locally; Lace
   detection via `window.midnight`. Production wiring follows Balor's frontend repo
   pattern (DApp Connector API + Midnight.js providers), upgraded to Midnight.js 6.

## Kaskad reference (what we mirrored)

Kaskad is a non-custodial pooled lending protocol from the Kaspa ecosystem (live on
Igra L2, Robinhood Chain, Hemi): per-asset pools, supply to earn variable interest,
borrow against collateral up to per-asset LTV, utilization-curve rates, health
factor, partial permissionless liquidations, oracle pricing, bounded governance.
We mirror pools/rates/health/partial-liquidation UX and add the thing Kaskad
doesn't have: a private credit score that improves terms. Sources:
https://www.kaskad.app/faq · https://docs.kaskad.app/docs · https://www.kaskad.app/protocol

## Roadmap to real Midnight deployment

1. Install Compact toolchain 0.37.0 (`compact update 0.37.0`), compile both
   contracts, fix any syntax drift, commit `managed/` artifacts + `.compact` sources
   (missing from the original repo — commit them this time).
2. Local devnet: node + indexer + proof server 9.0.2 (Docker), deploy, run the
   witness flow end-to-end. Upgrade Balor's repos Midnight.js 4.1.1 → 6.0.0,
   wallet SDK 1.2 → 2.0.1 (Ledger 9; 4.1.1 cannot transact on current Preprod).
3. Frontend: merge this demo UI into `private-credit-score-frontend` (React/Vite),
   wire Lace + DApp Connector proof provider, keep demo mode as fallback.
4. Preprod deploy (faucet tNIGHT, local proof server on :6300 — Lace requires it).
5. Real adapters in order: Morpho Read API (no key, day one) → Aave/Compound/Spark
   subgraphs (free Graph key) → Solana RPC+Helius → Blend Soroban/Horizon →
   Cardano Blockfrost → Kaskad subgraph → Midnight indexer. Signed-attestation
   registry first; Brevis/Axiom coprocessor proofs for EVM history next.
6. Oracle: replace mock prices with a signed price attestation feed; add
   staleness checks. Token transfers via Compact standard library shielded/
   unshielded APIs. Audit + tranche caps before any mainnet value.

## Limitations (explicit)

- Mock histories/prices/personas; JS attestation is not zero-knowledge.
- Compact contracts uncompiled (toolchain download blocked in build env).
- No live Midnight DeFi credit data exists to read yet — adapter seam only.
- Credit-line default risk is modelled, not solved: caps + reserve + tier gating
  are mitigations, and undercollateralized lending needs real default data.
- Score formula is a transparent heuristic, not a validated credit model.
