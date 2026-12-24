import type { ConnectedAPI } from '@midnightntwrk/dapp-connector-api';
import { dappConnectorProofProvider } from '@midnightntwrk/midnight-js-dapp-connector-proof-provider';
import { FetchZkConfigProvider } from '@midnightntwrk/midnight-js-fetch-zk-config-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { CostModel, Transaction } from '@midnightntwrk/midnight-js-protocol/v9';
import {
  createLedger9MidnightProvider,
  createLedger9WalletProvider,
  type MidnightProvider,
  type WalletProvider,
} from '@midnightntwrk/midnight-js-types';
import { fromHex, toHex, validatePassword } from '@midnightntwrk/midnight-js-utils';
import { Buffer } from 'buffer';
import {
  PRIVATE_STATE_ID,
  type CreditScoreCircuits,
  type CreditScorePrivateState,
  type CreditScoreProviders,
} from './contract';
import type { NetworkId } from './wallet';

// Midnight.js decodes the wallet's Bech32m keys with the Buffer global,
// which browsers do not have.
Object.assign(globalThis, { Buffer });

// Midnight-hosted Preview indexer; needs no token.
const PREVIEW_INDEXER_URI = 'https://indexer.preview.midnight.network/api/v4/graphql';
const PREVIEW_INDEXER_WS_URI =
  'wss://indexer.preview.midnight.network/api/v4/graphql/ws';

export interface IndexerChoice {
  indexerUri: string;
  indexerWsUri: string;
  /** Where the indexer came from, for display. Never includes a token. */
  source: string;
  /** Set when the choice is likely to fail (preprod without Blockfrost). */
  warning?: string;
}

function resolveIndexer(
  networkId: NetworkId,
  walletIndexerUri: string,
  walletIndexerWsUri: string,
): IndexerChoice {
  const envUri = import.meta.env.VITE_INDEXER_URI as string | undefined;
  const envWsUri = import.meta.env.VITE_INDEXER_WS_URI as string | undefined;
  if (envUri) {
    return {
      indexerUri: envUri,
      indexerWsUri: envWsUri ?? walletIndexerWsUri,
      source: 'VITE_INDEXER_URI (.env.local)',
    };
  }
  if (networkId === 'preview') {
    // Lace's built-in indexer default is a retired proxy (410 Gone), so
    // name the Midnight-hosted Preview indexer explicitly. No token needed.
    return {
      indexerUri: PREVIEW_INDEXER_URI,
      indexerWsUri: PREVIEW_INDEXER_WS_URI,
      source: 'Midnight-hosted Preview indexer (no token)',
    };
  }
  // Preprod public state is read from the Blockfrost indexer, which needs
  // a Midnight Preprod project ID in VITE_INDEXER_URI / VITE_INDEXER_WS_URI.
  // Without it we fall back to whatever the wallet reports, which in
  // current Lace is the retired proxy and will fail reads.
  return {
    indexerUri: walletIndexerUri,
    indexerWsUri: walletIndexerWsUri,
    source: 'wallet getConfiguration()',
    warning:
      'Preprod needs a Blockfrost indexer: set VITE_INDEXER_URI and ' +
      'VITE_INDEXER_WS_URI in .env.local (see README), then restart the dev server.',
  };
}

// The wallet speaks hex strings. Midnight.js speaks Ledger 9 transaction
// handles, so this bridge converts in both directions.
async function walletBridge(
  api: ConnectedAPI,
): Promise<{ walletProvider: WalletProvider; midnightProvider: MidnightProvider }> {
  const { shieldedCoinPublicKey, shieldedEncryptionPublicKey } =
    await api.getShieldedAddresses();

  return {
    walletProvider: createLedger9WalletProvider({
      getCoinPublicKey: () => shieldedCoinPublicKey,
      getEncryptionPublicKey: () => shieldedEncryptionPublicKey,
      balanceTx: async (tx) => {
        const balanced = await api.balanceUnsealedTransaction(toHex(tx.serialize()));
        return fromHex(balanced.tx);
      },
    }),
    midnightProvider: createLedger9MidnightProvider(async (tx) => {
      await api.submitTransaction(toHex(tx.serialize()));
      return tx.deserialize({ v9: Transaction }).identifiers()[0];
    }),
  };
}

export interface BuiltProviders {
  providers: CreditScoreProviders;
  indexer: IndexerChoice;
  unshieldedAddress: string;
  /** Where proving happens for this wallet, for display. */
  proving: string;
}

export async function buildProviders(
  api: ConnectedAPI,
  networkId: NetworkId,
  password: string,
  walletRdns: string,
): Promise<BuiltProviders> {
  // Proving is delegated to the wallet through getProvingProvider. 1AM
  // proves in-browser; Lace forwards to its configured proof server.
  // Older Lace builds (< 2.1.0) do not expose the method at all.
  if (typeof api.getProvingProvider !== 'function') {
    throw new Error(
      'This wallet build does not expose getProvingProvider, so it cannot prove ' +
        'for this page. Update the wallet, or connect with 1AM instead.',
    );
  }
  // The private-state store only checks the password on its first write,
  // which happens after a deploy transaction has already landed. Check now.
  validatePassword(password);

  const config = await api.getConfiguration();
  const indexer = resolveIndexer(networkId, config.indexerUri, config.indexerWsUri);
  const { unshieldedAddress } = await api.getUnshieldedAddress();

  // Fetches keys/, zkir/ and compiler/ from public/credit-score/.
  const zkConfigProvider = new FetchZkConfigProvider<CreditScoreCircuits>(
    `${window.location.origin}/credit-score`,
    { fetchFunc: fetch.bind(window) },
  );

  const { walletProvider, midnightProvider } = await walletBridge(api);

  const providers: CreditScoreProviders = {
    privateStateProvider: levelPrivateStateProvider<
      typeof PRIVATE_STATE_ID,
      CreditScorePrivateState
    >({
      privateStoragePasswordProvider: () => password,
      accountId: unshieldedAddress,
    }),
    publicDataProvider: indexerPublicDataProvider(
      indexer.indexerUri,
      indexer.indexerWsUri,
    ),
    zkConfigProvider,
    // Proving goes through the wallet's getProvingProvider: in-browser
    // with 1AM, forwarded to the local proof server with Lace.
    proofProvider: await dappConnectorProofProvider(
      api,
      zkConfigProvider,
      CostModel.initialCostModel(),
    ),
    walletProvider,
    midnightProvider,
    // Midnight.js reads the network ID from here whenever it builds a tx.
    config: { networkId, ttlSeconds: 3600 },
  };

  const proving =
    walletRdns === 'com.midnight.1am'
      ? 'in your browser via 1AM (no proof server)'
      : walletRdns === 'io.lace.wallet'
        ? 'via Lace to its proof server (localhost:6300 by default)'
        : 'via the connected wallet';

  return { providers, indexer, unshieldedAddress, proving };
}
