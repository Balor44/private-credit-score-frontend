import { useEffect, useState } from 'react';
import type { InitialAPI } from '@midnightntwrk/dapp-connector-api';
import { findWallets } from '../lib/wallet';

/**
 * Wallets inject window.midnight asynchronously (and Lace uses a fresh UUID
 * key per page load), so poll briefly instead of reading once on mount.
 */
export function useWalletDetection(): InitialAPI[] {
  const [wallets, setWallets] = useState<InitialAPI[]>([]);

  useEffect(() => {
    const scan = () =>
      setWallets((prev) => {
        const found = findWallets();
        const same =
          prev.length === found.length &&
          prev.every((w, i) => w.rdns === found[i].rdns && w.name === found[i].name);
        return same ? prev : found;
      });
    scan();
    const timer = window.setInterval(scan, 500);
    const stop = window.setTimeout(() => window.clearInterval(timer), 15_000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
  }, []);

  return wallets;
}
