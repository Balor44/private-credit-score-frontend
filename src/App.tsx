import { useState } from 'react';
import { setNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
import { useWalletDetection } from './hooks/useWalletDetection';
import { connectWallet, disconnectWallet, type WalletConnection } from './lib/walletAdapter';
import { buildProviders } from './lib/providers';
import { buildCompiledContract } from './lib/contract';
import { deployContract, submitCallTx, findDeployedContract } from '@midnight-ntwrk/midnight-js-contracts';


setNetworkId('preprod');


const NETWORK_ID = 'preprod';
const PRIVATE_STATE_ID = 'creditScorePrivateState';


const privateStateProvider = {
  get: async () => undefined,
  set: async () => {},
  remove: async () => {},
  clear: async () => {},
};


function App() {
  const wallets = useWalletDetection();
  const [connection, setConnection] = useState<WalletConnection | null>(null);
  const [privateScore, setPrivateScore] = useState('750');
  const [threshold, setThreshold] = useState('500');
  const [contractAddress, setContractAddress] = useState('');
  const [addressInput, setAddressInput] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);


  async function handleConnect(walletName: string) {
    setError(null);
    try {
      const wallet = wallets.find((w) => w.name === walletName);
      if (!wallet) throw new Error('Wallet not found');
      const conn = await connectWallet(wallet.api, NETWORK_ID);
      setConnection(conn);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }


  async function handleDisconnect() {
    await disconnectWallet();
    setConnection(null);
    setContractAddress('');
    setResult(null);
  }


  function getProviders() {
    if (!connection) throw new Error('Not connected');
    const base = buildProviders(connection.api, connection.walletConfig);
    return { ...base, privateStateProvider };
  }


  async function handleDeploy() {
    setError(null);
    setBusy(true);
    try {
      const compiledContract = buildCompiledContract(() => BigInt(privateScore));
      const providers = getProviders();
      const deployed = await deployContract(providers, {
        compiledContract,
        privateStateId: PRIVATE_STATE_ID,
        initialPrivateState: {},
      });
      setContractAddress(deployed.deployTxData.public.contractAddress);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }


  async function handleConnectToContract() {
    setError(null);
    setBusy(true);
    try {
      const compiledContract = buildCompiledContract(() => BigInt(privateScore));
      const providers = getProviders();
      await findDeployedContract(providers, { compiledContract, contractAddress: addressInput });
      setContractAddress(addressInput);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }


  async function handleCheck() {
    setError(null);
    setBusy(true);
    setResult(null);
    try {
      const compiledContract = buildCompiledContract(() => BigInt(privateScore));
      const providers = getProviders();


      await submitCallTx(providers, {
        compiledContract,
        contractAddress,
        privateStateId: PRIVATE_STATE_ID,
        circuitId: 'checkCreditworthiness',
        args: [BigInt(threshold)],
      });


      const state = await providers.publicDataProvider.queryContractState(contractAddress);
      const contractModule = await import('./contract/compiled/contract/index.js');
      const ledgerState = contractModule.ledger(state.data);
      setResult(String(ledgerState.creditworthy));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }


  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-16">
      <div className="w-full max-w-lg">
        <p className="font-mono text-xs tracking-widest uppercase text-[var(--color-accent)] mb-3">
          Built on Midnight
        </p>
        <h1 className="text-4xl font-semibold mb-2">Private Credit Score</h1>
        <p className="text-[var(--color-muted)] mb-10">
          Prove you clear a lending threshold, without revealing your actual score.
        </p>


        <div className="bg-[var(--color-surface)] rounded-xl p-8">
          {!connection && (
            <div>
              <p className="text-sm text-[var(--color-muted)] mb-4">
                {wallets.length === 0 ? 'No wallet detected. Is Lace installed and unlocked?' : 'Connect your wallet to continue.'}
              </p>
              {wallets.map((w) => (
                <button
                  key={w.name}
                  onClick={() => handleConnect(w.name)}
                  className="w-full bg-[var(--color-accent)] text-[var(--color-bg)] rounded-md py-3 font-medium hover:opacity-90 transition"
                >
                  Connect {w.name}
                </button>
              ))}
            </div>
          )}


          {connection && !contractAddress && (
            <div className="flex flex-col gap-6">
              <div>
                <p className="text-xs font-mono text-[var(--color-muted)] mb-1">Connected</p>
                <p className="text-sm break-all">{connection.unshieldedAddress}</p>
                <button onClick={handleDisconnect} className="text-xs text-[var(--color-muted)] hover:text-[var(--color-text)] mt-2 underline">
                  Disconnect
                </button>
              </div>


              <div className="border-t border-white/10 pt-6">
                <label className="block text-sm mb-2">
                  Your private repayment score
                  <span className="block text-xs text-[var(--color-muted)] mt-1">This value never leaves your browser.</span>
                </label>
                <input
                  value={privateScore}
                  onChange={(e) => setPrivateScore(e.target.value)}
                  className="w-full bg-[var(--color-bg)] border border-white/10 rounded-md px-3 py-2 mb-3 font-mono"
                />
                <button
                  onClick={handleDeploy}
                  disabled={busy}
                  className="w-full bg-[var(--color-accent)] text-[var(--color-bg)] rounded-md py-3 font-medium hover:opacity-90 transition disabled:opacity-50"
                >
                  {busy ? 'Deploying...' : 'Deploy new contract'}
                </button>
              </div>


              <div className="border-t border-white/10 pt-6">
                <label className="block text-sm mb-2">Or connect to an existing contract</label>
                <input
                  value={addressInput}
                  onChange={(e) => setAddressInput(e.target.value)}
                  placeholder="Contract address"
                  className="w-full bg-[var(--color-bg)] border border-white/10 rounded-md px-3 py-2 mb-3 font-mono text-sm"
                />
                <button
                  onClick={handleConnectToContract}
                  disabled={busy}
                  className="w-full border border-white/20 rounded-md py-3 font-medium hover:border-white/40 transition disabled:opacity-50"
                >
                  {busy ? 'Connecting...' : 'Connect to contract'}
                </button>
              </div>
            </div>
          )}


          {connection && contractAddress && (
            <div className="flex flex-col gap-6">
              <div>
                <p className="text-xs font-mono text-[var(--color-muted)] mb-1">Contract</p>
                <p className="text-sm break-all">{contractAddress}</p>
              </div>


              <div>
                <label className="block text-sm mb-2">Lending threshold</label>
                <input
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  className="w-full bg-[var(--color-bg)] border border-white/10 rounded-md px-3 py-2 mb-3 font-mono"
                />
                <button
                  onClick={handleCheck}
                  disabled={busy}
                  className="w-full bg-[var(--color-accent)] text-[var(--color-bg)] rounded-md py-3 font-medium hover:opacity-90 transition disabled:opacity-50"
                >
                  {busy ? 'Checking...' : 'Check creditworthiness'}
                </button>
              </div>


              {result && (
                <div className="text-center py-4">
                  <p className="text-xs font-mono text-[var(--color-muted)] uppercase tracking-widest mb-1">Result</p>
                  <p className={`text-2xl font-semibold ${result === 'true' ? 'text-[var(--color-verified)]' : 'text-red-400'}`}>
                    Creditworthy: {result}
                  </p>
                  <p className="text-xs text-[var(--color-muted)] mt-2">Your actual score was never sent or shown.</p>
                </div>
              )}
            </div>
          )}
        </div>


        {error && (
          <p className="text-red-400 text-sm mt-6 bg-red-400/10 rounded-md p-3">Error: {error}</p>
        )}
      </div>
    </div>
  );
}


export default App;
