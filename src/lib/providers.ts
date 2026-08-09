import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import type { ConnectedAPI, Configuration } from '@midnight-ntwrk/dapp-connector-api';

export function buildProviders(wallet: ConnectedAPI, config: Configuration) {
  const walletProvider = {
    getCoinPublicKey: async () => {
      const addresses = await wallet.getShieldedAddresses();
      return addresses.shieldedCoinPublicKey;
    },
    getEncryptionPublicKey: async () => {
      const addresses = await wallet.getShieldedAddresses();
      return addresses.shieldedEncryptionPublicKey;
    },
    balanceTx: async (tx: any) => {
      const result = await wallet.balanceUnsealedTransaction(tx);
      return result.tx;
    },
    submitTx: async (tx: any) => {
      await wallet.submitTransaction(tx);
      return tx;
    },
  };

  return {
    publicDataProvider: indexerPublicDataProvider(config.indexerUri, config.indexerWsUri),
    proofProvider: httpClientProofProvider(config.proverServerUri ?? ''),
    walletProvider,
    midnightProvider: walletProvider,
  };
}
