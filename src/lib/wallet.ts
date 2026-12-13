import type { ConnectedAPI, InitialAPI } from '@midnightntwrk/dapp-connector-api';

export type NetworkId = 'preview' | 'preprod';

export const NETWORKS: { id: NetworkId; label: string; faucet: string }[] = [
  {
    id: 'preview',
    label: 'Preview (default, no indexer token)',
    faucet: 'https://midnight-tmnight-preview.nethermind.dev/',
  },
  {
    id: 'preprod',
    label: 'Preprod (needs Blockfrost indexer)',
    faucet: 'https://midnight-tmnight-preprod.nethermind.dev/',
  },
];

export function defaultNetworkId(): NetworkId {
  return import.meta.env.VITE_NETWORK_ID === 'preprod' ? 'preprod' : 'preview';
}

// Every installed wallet adds an entry to window.midnight under a freshly
// generated UUID key, so never look a wallet up by a fixed key. Identify
// wallets by rdns + apiVersion instead (Lace reports rdns io.lace.wallet).
export function findWallets(): InitialAPI[] {
  const wallets = Object.values(window.midnight ?? {}).filter(
    (wallet) =>
      wallet != null &&
      typeof wallet.connect === 'function' &&
      typeof wallet.apiVersion === 'string' &&
      wallet.apiVersion.startsWith('4.'),
  );
  // Prefer Lace, keep any other 4.x wallet selectable after it.
  return wallets.sort((a, b) =>
    a.rdns === 'io.lace.wallet' ? -1 : b.rdns === 'io.lace.wallet' ? 1 : 0,
  );
}

export async function connectWallet(
  wallet: InitialAPI,
  networkId: NetworkId,
): Promise<ConnectedAPI> {
  const api = await wallet.connect(networkId);
  const status = await api.getConnectionStatus();
  if (status.status !== 'connected' || status.networkId !== networkId) {
    throw new Error(
      `The wallet is not connected to ${networkId}. Switch Lace to ${networkId} and try again.`,
    );
  }
  return api;
}

/** Human-readable message for wallet / Midnight.js errors. */
export function describeError(error: unknown): string {
  if (error == null) return 'Unknown error';
  const e = error as {
    type?: string;
    reason?: string;
    message?: string;
    name?: string;
    cause?: { message?: string };
  };
  // Wallet errors are not instances of an importable class; check `type`.
  if (e.type === 'DAppConnectorAPIError' && e.reason) return e.reason;
  // Midnight.js wraps wallet failures during deploy/call in ProviderFailedError.
  if (e.name === 'ProviderFailedError' && e.cause?.message) return e.cause.message;
  return e.message || e.name || String(error);
}
