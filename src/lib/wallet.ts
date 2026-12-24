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

/**
 * Wallets we know by rdns, in preference order.
 *
 * 1AM first: it is Midnight-native, proves in-browser through
 * getProvingProvider (no local proof server to run), and is shielded by
 * default. Lace is the fallback; it forwards proving to the proof server
 * in its Midnight settings (http://localhost:6300 by default), and its
 * Midnight sync can stall on "Syncing / Check failed", which is exactly
 * the failure this ordering routes around. Any other connector 4.x wallet
 * (Gero, Ctrl, ...) is still listed after these two.
 */
export const KNOWN_WALLETS: {
  rdns: string;
  label: string;
  hint: string;
  installUrl: string;
}[] = [
  {
    rdns: 'com.midnight.1am',
    label: '1AM',
    hint: 'Recommended. Midnight-native, proves in your browser, no proof server to run.',
    installUrl: 'https://1am.xyz',
  },
  {
    rdns: 'io.lace.wallet',
    label: 'Lace',
    hint: 'Fallback. Needs a local proof server (localhost:6300) in its Midnight settings.',
    installUrl: 'https://www.lace.io',
  },
];

export function walletHint(wallet: InitialAPI): string {
  return (
    KNOWN_WALLETS.find((w) => w.rdns === wallet.rdns)?.hint ??
    'Midnight wallet (DApp Connector 4.x).'
  );
}

function preference(wallet: InitialAPI): number {
  const index = KNOWN_WALLETS.findIndex((w) => w.rdns === wallet.rdns);
  return index === -1 ? KNOWN_WALLETS.length : index;
}

/**
 * Every installed wallet adds an entry to window.midnight under a freshly
 * generated UUID key (1AM also answers to window.midnight['1am']), so never
 * look a wallet up by a fixed key. Identify wallets by rdns + apiVersion.
 * A wallet may inject several API versions; keep the newest 4.x per rdns.
 */
export function findWallets(
  injected: Record<string, InitialAPI> | undefined =
    typeof window === 'undefined' ? undefined : window.midnight,
): InitialAPI[] {
  const byRdns = new Map<string, InitialAPI>();
  for (const wallet of Object.values(injected ?? {})) {
    if (
      wallet == null ||
      typeof wallet.connect !== 'function' ||
      typeof wallet.apiVersion !== 'string' ||
      !wallet.apiVersion.startsWith('4.') ||
      typeof wallet.rdns !== 'string' ||
      wallet.rdns === ''
    ) {
      continue;
    }
    const existing = byRdns.get(wallet.rdns);
    if (!existing || wallet.apiVersion > existing.apiVersion) {
      byRdns.set(wallet.rdns, wallet);
    }
  }
  return [...byRdns.values()].sort(
    (a, b) => preference(a) - preference(b) || a.name.localeCompare(b.name),
  );
}

/**
 * Re-read window.midnight at click time. Detection polling stops after
 * 15s, and an extension reload can leave the captured InitialAPI object
 * pointing at a dead context whose connect() never opens a popup.
 * Always connect through the freshest injection for that rdns.
 */
export function freshWallet(rdns: string): InitialAPI | undefined {
  return findWallets().find((wallet) => wallet.rdns === rdns);
}

export async function connectWallet(
  wallet: InitialAPI,
  networkId: NetworkId,
): Promise<ConnectedAPI> {
  console.info(
    `[private-credit] calling ${wallet.name}.connect('${networkId}') ` +
      `(rdns ${wallet.rdns}, apiVersion ${wallet.apiVersion})`,
  );
  const api = await wallet.connect(networkId);
  const status = await api.getConnectionStatus();
  if (status.status !== 'connected') {
    throw new Error(
      `${wallet.name} did not finish connecting. Unlock it, approve the connection, and try again.`,
    );
  }
  if (status.networkId !== networkId) {
    throw new Error(
      `${wallet.name} is on ${status.networkId}, but this page is set to ${networkId}. ` +
        `Switch ${wallet.name} to ${networkId} (or change the network above) and try again.`,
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

export type ErrorKind =
  | 'wrong-network'
  | 'sync'
  | 'rejected'
  | 'proving'
  | 'funds'
  | 'other';

/**
 * Classify a failure so the page can offer the right recovery: retry,
 * switch wallet, switch network, or start the proof server. The sync kind
 * covers the Lace "Syncing / Check failed" stall and indexer timeouts.
 */
export function classifyError(error: unknown): { kind: ErrorKind; hint: string } {
  const message = describeError(error).toLowerCase();
  if (/is on (preview|preprod|mainnet|undeployed)|wrong network|network mismatch/.test(message)) {
    return {
      kind: 'wrong-network',
      hint: 'The wallet and this page are on different networks. Align them, then retry.',
    };
  }
  if (
    /sync|check failed|indexer|websocket|timed out|timeout|not synced|connection.*(closed|lost|failed)/.test(
      message,
    )
  ) {
    return {
      kind: 'sync',
      hint:
        'The wallet looks stuck syncing. Retry once; if it stalls again, switch wallet ' +
        '(1AM proves and syncs in-browser) instead of waiting on it.',
    };
  }
  if (/reject|denied|declined|cancelled|canceled|user refused/.test(message)) {
    return {
      kind: 'rejected',
      hint: 'The request was declined in the wallet. Retry and approve it there.',
    };
  }
  if (/proof|prover|6300|econnrefused|fetch failed/.test(message)) {
    return {
      kind: 'proving',
      hint:
        'Proving failed. With 1AM proving runs in your browser; with Lace the local ' +
        'proof server must be running on localhost:6300.',
    };
  }
  if (/insufficient|dust|not enough|balance/.test(message)) {
    return {
      kind: 'funds',
      hint:
        'The wallet needs tNIGHT registered for DUST to pay fees. Fund it from the ' +
        'faucet, generate DUST in the wallet, then retry.',
    };
  }
  return { kind: 'other', hint: 'Retry, or switch wallet if it keeps failing.' };
}
