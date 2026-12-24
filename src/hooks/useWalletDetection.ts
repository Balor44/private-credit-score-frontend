import { useEffect, useState } from 'react';
import type { InitialAPI } from '@midnightntwrk/dapp-connector-api';
import { findWallets } from '../lib/wallet';

/**
 * Wallets inject window.midnight asynchronously (Lace uses a fresh UUID key
 * per page load, 1AM answers to window.midnight['1am']), so poll briefly
 * instead of reading once on mount. `scanDone` flips after the poll window
 * so the page can distinguish "still looking" from "no wallet installed".
 */
export function useWalletDetection(): { wallets: InitialAPI[]; scanDone: boolean } {
  const [wallets, setWallets] = useState<InitialAPI[]>([]);
  const [scanDone, setScanDone] = useState(false);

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
    const stop = window.setTimeout(() => {
      window.clearInterval(timer);
      scan();
      setScanDone(true);
    }, 15_000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
  }, []);

  return { wallets, scanDone };
}
