import { useEffect, useState } from 'react';
import type { InitialAPI } from '@midnight-ntwrk/dapp-connector-api';

declare global {
  interface Window {
    midnight?: Record<string, InitialAPI>;
  }
}

export interface DetectedWallet {
  name: string;
  api: InitialAPI;
}

export function useWalletDetection() {
  const [wallets, setWallets] = useState<DetectedWallet[]>([]);

  useEffect(() => {
    const found: DetectedWallet[] = [];
    if (window.midnight) {
      for (const name of Object.keys(window.midnight)) {
        found.push({ name, api: window.midnight[name] });
      }
    }
    setWallets(found);
  }, []);

  return wallets;
}
