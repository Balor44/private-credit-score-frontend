# Private Credit Score — Midnight frontend (Ledger 9)

Prove `score >= threshold` on Midnight without revealing the score.
The Compact circuit reads the score from a private witness and publishes
only the boolean `creditworthy` to public ledger state.

React + Vite + TypeScript, Midnight Academy design (`#0b0e1a` / `#7c5cff` /
`#38e5c0` / Inter), mobile-clean single card.

## Status (honest)

- **Builds and lints clean** (`npm run build`, `npm run lint`) against the
  current stack below. Dev server serves the page and the ZK assets.
- **Not deployed, and not yet run end-to-end against a live wallet.**
  Nothing has been submitted to any network. The first real deploy/call
  happens when Balor funds Lace with tNIGHT, registers it for DUST, starts
  the proof server, and approves the transactions himself (steps below).
- Test networks only: **Preview** (default) or **Preprod**. No mainnet,
  no real funds, no secrets in this repo.

## Stack

| Piece | Version |
| --- | --- |
| Midnight.js (`@midnightntwrk/*`, no hyphen) | 6.0.0 |
| DApp Connector API (`@midnightntwrk/dapp-connector-api`) | 4.1.0 (wallets reporting `apiVersion` 4.x) |
| Compact toolchain / language | 0.37.0 / 0.29 |
| Compact runtime | 0.22.0 |
| Ledger | 9 (`ledger-v9`, `onchain-runtime-v4`) |
| Proof server | 9.0.2 at `http://localhost:6300` (via Lace settings) |
| Node.js | >= 22.12 |

Reference: <https://docs.midnight.network/guides/browser-dapp>

## How it works

- `src/contract/credit-score.compact` — the whole contract:
  `witness getRepaymentScore(): Uint<16>`, public
  `ledger creditworthy: Boolean`, and
  `checkCreditworthiness(threshold)` which publishes only
  `disclose(score >= threshold)`.
- `src/contract/managed/credit-score/` — compiler output (do not edit).
  `keys/`, `zkir/` and `compiler/` are copied to `public/credit-score/`
  so the page serves them from its own origin for `FetchZkConfigProvider`.
- `src/lib/wallet.ts` — finds wallets in `window.midnight` by `rdns` +
  `apiVersion` 4.x (Lace = `io.lace.wallet`; the UUID key changes every
  page load), then `connect(networkId)` and verifies connection status.
- `src/lib/providers.ts` — builds the six Midnight.js providers:
  wallet bridge (`createLedger9WalletProvider` /
  `createLedger9MidnightProvider`, hex ↔ Ledger 9 handles),
  `dappConnectorProofProvider` (proving via Lace → local proof server),
  `FetchZkConfigProvider` at `<origin>/credit-score`,
  `levelPrivateStateProvider` (password + `accountId` = unshielded
  address; encrypted IndexedDB), `indexerPublicDataProvider`, and
  `config: { networkId, ttlSeconds: 3600 }`.
- `src/lib/contract.ts` — private state type `{ repaymentScore: number }`,
  the witness (reads the score from private state only), and the
  `CompiledContract` binding.
- `src/App.tsx` — network select (Preview default / Preprod),
  private-state password, connect Lace, deploy, join by address,
  set private score + public threshold, call `checkCreditworthiness`,
  read the public boolean back via the indexer
  (`queryContractState` + generated `ledger()` decoder).

Private-state notes:

- The score lives only in this browser profile's encrypted IndexedDB,
  scoped to the wallet account and contract address. Another browser
  starts empty even with the same wallet.
- Password rules (checked before connecting): at least 16 characters,
  at least three of uppercase / lowercase / digits / symbols, no character
  repeated more than 3 times in a row, no sequences like `1234` or `abcd`.
  A wrong password cannot decrypt stored state — there is no recovery.
- Joining only passes `initialPrivateState` when nothing is stored for
  that contract, so rejoining never overwrites your stored score.
- Keep the page open until a deploy/call finishes: private state and the
  contract signing key are saved only after the transaction is final.

## Setup

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc -b && vite build
npm run lint
```

### 1. Proof server (required for proving)

Lace forwards proving requests to the proof server address in its
Midnight settings, `http://localhost:6300` by default. Run proof
server 9.0.2 locally with Docker:

```bash
docker run -d --name proof-server -p 127.0.0.1:6300:6300 \
  -e MIDNIGHT_PROOF_SERVER_VERBOSE=true \
  midnightntwrk/proof-server:9.0.2

curl http://127.0.0.1:6300/version   # expect: 9.0.2
```

Publish the port on `127.0.0.1` only — the proof server has no
authentication. In Lace: Settings → Midnight → proof server
`Local (http://localhost:6300)`.

### 2. Wallet + funds (testnet only)

1. Install Lace, create/unlock a wallet, switch it to **Preview**
   (or Preprod if you are testing there).
2. Get tNIGHT from the faucet for that network:
   - Preview: <https://midnight-tmnight-preview.nethermind.dev/>
   - Preprod: <https://midnight-tmnight-preprod.nethermind.dev/>
3. Register the tNIGHT for **DUST** generation in Lace and wait for a
   DUST balance — every deploy and call pays its fee in DUST.

### 3. Indexer

- **Preview (default): nothing to configure.** The app uses the
  Midnight-hosted Preview indexer
  (`https://indexer.preview.midnight.network/api/v4/graphql`), no token.
  It deliberately does not trust the wallet-reported indexer, whose
  built-in default is a retired proxy that answers `410 Gone`.
- **Preprod: Blockfrost token required.** Public state is read from the
  Blockfrost indexer. Create a Blockfrost project for the
  **Midnight Preprod** network, copy `.env.example` to `.env.local`, and
  fill in both lines with your project ID:

  ```bash
  VITE_INDEXER_URI=https://midnight-preprod.blockfrost.io/api/v0?project_id=<your-preprod-project-id>
  VITE_INDEXER_WS_URI=wss://midnight-preprod.blockfrost.io/api/v0/ws?project_id=<your-preprod-project-id>
  ```

  Restart `npm run dev` after editing `.env.local`. Vite embeds `VITE_`
  values in the page, so anyone who loads it can read the project ID —
  use a project created for testing. `.env.local` is gitignored.
  Without it, Preprod falls back to the wallet-reported indexer and the
  app shows a warning; reads will likely fail.

## Test it end-to-end (Balor)

1. Start the proof server (above) and confirm `curl` prints `9.0.2`.
2. `npm install && npm run dev`, open the printed URL.
3. Leave the network on **Preview**; make sure Lace is also on Preview,
   unlocked, funded with tNIGHT and showing a DUST balance.
4. Enter a private-state password that satisfies the hint, then
   **Connect Lace**. Approve in Lace. You should see your unshielded
   address and "Indexer: Midnight-hosted Preview indexer (no token)".
5. Set your private score (e.g. `750`) and **Deploy new contract**.
   Approve in Lace; keep the page open until the contract address
   appears. Copy the address.
6. Set a threshold below your score (e.g. `500`) and
   **Check creditworthiness**. Approve in Lace. Expect
   "Creditworthy: true" with a tx id + block height, read back from the
   indexer. Try a threshold above your score (e.g. `800`) to see
   `false`. Your score itself never appears on-chain.
7. Reload the page, reconnect with the **same password**, paste the
   contract address, **Join contract** — your stored score is restored
   and the public result is read back.
8. Optional Preprod run: set the Blockfrost lines in `.env.local`,
   restart dev, switch both the page and Lace to Preprod, fund from the
   Preprod faucet, repeat. A Preview contract address does not exist on
   Preprod.

Common failures: wallet on a different network than the page
(`Invalid network ID` / mismatch), proof server not running (proving
hangs/fails), no DUST (balance step fails), weak password (rejected
before connecting), wrong password on rejoin
(`The password does not match this store`), Preprod without Blockfrost
(indexer fetch fails before the wallet sees a transaction).

## Recompiling the contract

Only needed if `credit-score.compact` changes. With Compact toolchain
0.37.0:

```bash
compact compile +0.37.0 src/contract/credit-score.compact \
  src/contract/managed/credit-score
cp -R src/contract/managed/credit-score/keys \
      src/contract/managed/credit-score/zkir \
      src/contract/managed/credit-score/compiler \
      public/credit-score/
```

Recompiling changes the verifier keys: contracts deployed from the old
output can no longer be joined from the new build.

## Layout

```
src/
  App.tsx                        UI + deploy/join/call/read flow
  hooks/useWalletDetection.ts    polls window.midnight for 4.x wallets
  lib/wallet.ts                  findWallets / connect / error formatting
  lib/providers.ts               Midnight.js providers + indexer choice
  lib/contract.ts                private state, witness, CompiledContract
  contract/credit-score.compact  contract source (pragma 0.29)
  contract/managed/credit-score/ compiler output (generated)
public/credit-score/             keys/ zkir/ compiler/ served to the page
.env.example                     optional network / Blockfrost indexer config
```
