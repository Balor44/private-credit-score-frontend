import { useState } from 'react';
import { useWalletDetection } from './hooks/useWalletDetection';
import { connectWallet, disconnectWallet, type WalletConnection } from './lib/walletAdapter';

const NETWORK_ID = 'preprod';

function App() {
  const wallets = useWalletDetection();
  const [connection, setConnection] = useState<WalletConnection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  async function handleConnect(walletName: string) {
    setError(null);
    setConnecting(true);
    try {
      const wallet = wallets.find((w) => w.name === walletName);
      if (!wallet) throw new Error('Wallet not found');
      const conn = await connectWallet(wallet.api, NETWORK_ID);
      setConnection(conn);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }

  async function handleDisconnect() {
    await disconnectWallet();
    setConnection(null);
  }

  return (
    <div style={{ maxWidth: 600, margin: '4rem auto', fontFamily: 'monospace' }}>
      <h1>Private Credit Score</h1>

      {!connection && (
        <div>
          <p>Detected wallets: {wallets.length === 0 ? 'none' : wallets.map((w) => w.name).join(', ')}</p>
          {wallets.map((w) => (
            <button key={w.name} onClick={() => handleConnect(w.name)} disabled={connecting}>
              {connecting ? 'Connecting...' : `Connect ${w.name}`}
            </button>
          ))}
          {wallets.length === 0 && <p style={{ color: 'orange' }}>No wallet detected. Is Lace installed and unlocked?</p>}
        </div>
      )}

      {connection && (
        <div>
          <p>Unshielded address: {connection.unshieldedAddress}</p>
          <p>Shielded address: {connection.shieldedAddress}</p>
          <button onClick={handleDisconnect}>Disconnect</button>
        </div>
      )}

      {error && <p style={{ color: 'red' }}>Error: {error}</p>}
    </div>
  );
}

export default App;
