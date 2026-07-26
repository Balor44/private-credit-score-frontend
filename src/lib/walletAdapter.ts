import type { InitialAPI, ConnectedAPI, Configuration } from '@midnight-ntwrk/dapp-connector-api';

export interface WalletConnection {
  api: ConnectedAPI;
  unshieldedAddress: string;
  shieldedAddress: string;
  walletConfig: Configuration;
}

// Connects to a specific wallet instance, following the real DApp Connector API:
// call connect(networkId), wait for the promise (the wallet typically shows an
// approval dialog before resolving).
export async function connectWallet(wallet: InitialAPI, networkId: string): Promise<WalletConnection> {
  console.log('Connecting to wallet, apiVersion:', wallet.apiVersion);

  const connected: ConnectedAPI = await wallet.connect(networkId);

  const { unshieldedAddress } = await connected.getUnshieldedAddress();
  const { shieldedAddress } = await connected.getShieldedAddresses();

  // Respect the user's own wallet configuration (indexer/node/proof server),
  // rather than hardcoding our own, per the DApp Connector API's own guidance.
  const walletConfig = await connected.getConfiguration();

  return {
    api: connected,
    unshieldedAddress,
    shieldedAddress,
    walletConfig,
  };
}

export async function disconnectWallet(): Promise<void> {
  // The DApp Connector API has no explicit disconnect method; disconnecting
  // is DApp-side state reset. Kept as an explicit function for a clear UI
  // action and a single place for any future teardown logic.
  console.log('Disconnected (DApp-side state cleared)');
}
