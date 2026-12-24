import { useRef, useState } from 'react';
import type { ConnectedAPI, InitialAPI } from '@midnightntwrk/dapp-connector-api';
import { deployContract, findDeployedContract } from '@midnightntwrk/midnight-js-contracts';
import { ContractState } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import { useWalletDetection } from './hooks/useWalletDetection';
import {
  compiledCreditScore,
  ledger,
  PRIVATE_STATE_ID,
  type CreditScoreContract,
  type CreditScoreProviders,
} from './lib/contract';
import { buildProviders, type IndexerChoice } from './lib/providers';
import {
  classifyError,
  connectWallet,
  defaultNetworkId,
  describeError,
  freshWallet,
  KNOWN_WALLETS,
  NETWORKS,
  walletHint,
  type ErrorKind,
  type NetworkId,
} from './lib/wallet';

interface Session {
  walletName: string;
  networkId: NetworkId;
  unshieldedAddress: string;
  providers: CreditScoreProviders;
  indexer: IndexerChoice;
  proving: string;
}

interface PageError {
  message: string;
  kind: ErrorKind;
  hint: string;
}

type Busy = 'connect' | 'deploy' | 'join' | 'check' | 'read' | null;

const PASSWORD_HINT =
  'Encrypts your private score in this browser (IndexedDB). At least 16 characters, ' +
  'at least three of: uppercase, lowercase, digits, symbols. No character repeated ' +
  'more than 3 times in a row, and no sequences like 1234 or abcd. ' +
  'Use the same password when you come back to this contract in this browser.';

function parseUint16(label: string, value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 65535) {
    throw new Error(`${label} must be a whole number between 0 and 65535.`);
  }
  return n;
}

const inputClass =
  'w-full bg-[var(--color-bg)] border border-white/10 rounded-md px-3 py-2.5 font-mono text-base outline-none focus:border-[var(--color-accent)]';
const primaryClass =
  'w-full bg-[var(--color-accent)] text-white rounded-md py-3 font-medium hover:opacity-90 transition disabled:opacity-50';
const secondaryClass =
  'w-full border border-white/20 rounded-md py-3 font-medium hover:border-white/40 transition disabled:opacity-50';

function App() {
  const { wallets, scanDone } = useWalletDetection();
  const [networkId, setNetworkId] = useState<NetworkId>(defaultNetworkId);
  const [password, setPassword] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [contract, setContract] = useState<CreditScoreContract | null>(null);
  const [contractAddress, setContractAddress] = useState('');
  const [addressInput, setAddressInput] = useState('');
  const [privateScore, setPrivateScore] = useState('750');
  const [threshold, setThreshold] = useState('500');
  const [result, setResult] = useState<boolean | null>(null);
  const [lastTx, setLastTx] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<PageError | null>(null);
  const [lastWallet, setLastWallet] = useState<InitialAPI | null>(null);
  // Wallet approved, but providers not built yet because the private-state
  // password was missing/invalid. Kept so finishing does not re-trigger
  // the extension popup.
  const [pending, setPending] = useState<{
    wallet: InitialAPI;
    api: ConnectedAPI;
  } | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const faucet = NETWORKS.find((n) => n.id === networkId)?.faucet;

  async function run(kind: Exclude<Busy, null>, action: () => Promise<void>) {
    setError(null);
    setNotice(null);
    setBusy(kind);
    try {
      await action();
    } catch (err) {
      setError({ message: describeError(err), ...classifyError(err) });
    } finally {
      setBusy(null);
    }
  }

  function resetConnection() {
    // The DApp Connector API has no disconnect method; this is DApp-side
    // state reset. Private state stays encrypted in this browser.
    setSession(null);
    setPending(null);
    setContract(null);
    setContractAddress('');
    setResult(null);
    setLastTx(null);
  }

  async function finishConnect(wallet: InitialAPI, api: ConnectedAPI) {
    const built = await buildProviders(api, networkId, password, wallet.rdns);
    setPending(null);
    setSession({
      walletName: wallet.name,
      networkId,
      unshieldedAddress: built.unshieldedAddress,
      providers: built.providers,
      indexer: built.indexer,
      proving: built.proving,
    });
    setNotice(`Connected to ${wallet.name} on ${networkId}. Proving ${built.proving}.`);
  }

  // Clicking Connect must trigger the wallet popup first. The private-state
  // password only encrypts local state; gating connect() on it made the
  // buttons look dead (no popup, error rendered below the card). Ask for
  // the password after approval instead, keeping the ConnectedAPI pending.
  const handleConnect = (wallet: InitialAPI) =>
    run('connect', async () => {
      setLastWallet(wallet);
      const fresh = freshWallet(wallet.rdns) ?? wallet;
      setNotice(
        `Opening ${fresh.name}… approve the connection in the extension popup ` +
          `(check the toolbar icon if no popup appears).`,
      );
      const api = await connectWallet(fresh, networkId);
      if (!password) {
        setPending({ wallet: fresh, api });
        setNotice(
          `${fresh.name} approved. Now enter a private-state password above ` +
            `and press "Finish connecting".`,
        );
        passwordRef.current?.focus();
        return;
      }
      try {
        await finishConnect(fresh, api);
      } catch (err) {
        // e.g. password too weak: keep the approved connection pending so
        // fixing the password does not re-trigger the popup.
        setPending({ wallet: fresh, api });
        passwordRef.current?.focus();
        throw err;
      }
    });

  const handleFinish = () =>
    run('connect', async () => {
      if (!pending) throw new Error('Connect your wallet first.');
      if (!password) {
        passwordRef.current?.focus();
        throw new Error('Enter a private-state password, then press "Finish connecting".');
      }
      await finishConnect(pending.wallet, pending.api);
    });

  const handleDeploy = () =>
    run('deploy', async () => {
      if (!session) throw new Error('Connect your wallet first.');
      const score = parseUint16('Private score', privateScore);
      setNotice(`Deploying… approve in ${session.walletName} and keep this page open until it finishes.`);
      const deployed = await deployContract(session.providers, {
        compiledContract: compiledCreditScore,
        privateStateId: PRIVATE_STATE_ID,
        initialPrivateState: { repaymentScore: score },
      });
      const address = deployed.deployTxData.public.contractAddress;
      setContract(deployed);
      setContractAddress(address);
      setAddressInput(address);
      setResult(null);
      setNotice('Deployed. Copy the contract address to rejoin after a reload.');
    });

  const handleJoin = () =>
    run('join', async () => {
      if (!session) throw new Error('Connect your wallet first.');
      const address = addressInput.trim().toLowerCase();
      if (!address) throw new Error('Paste a contract address first.');
      // Passing initialPrivateState overwrites whatever is stored for this
      // contract, so only pass it when this browser has nothing stored yet.
      const stored = await session.providers.privateStateProvider
        .forContract(address)
        .get(PRIVATE_STATE_ID);
      const joined = await findDeployedContract(session.providers, {
        contractAddress: address,
        compiledContract: compiledCreditScore,
        privateStateId: PRIVATE_STATE_ID,
        ...(stored === null
          ? {
              initialPrivateState: {
                repaymentScore: parseUint16('Private score', privateScore),
              },
            }
          : {}),
      });
      setContract(joined);
      setContractAddress(address);
      if (stored !== null) {
        setPrivateScore(String(stored.repaymentScore));
        setNotice('Joined. Your stored private score was restored from this browser.');
      } else {
        setNotice('Joined with the private score above as your starting private state.');
      }
      await readPublicState(address);
    });

  async function readPublicState(address: string) {
    if (!session) throw new Error('Connect your wallet first.');
    const read = await session.providers.publicDataProvider.queryContractState(address);
    if (read === null) {
      setResult(null);
      throw new Error('No contract state found at that address on this network (yet).');
    }
    const state = ledger(read.contractState.deserialize({ v9: ContractState }).data);
    setResult(state.creditworthy);
    return state.creditworthy;
  }

  const handleRead = () =>
    run('read', async () => {
      const address = (contractAddress || addressInput).trim().toLowerCase();
      if (!address) throw new Error('Deploy or paste a contract address first.');
      await readPublicState(address);
      setNotice('Public state read from the indexer. Only the boolean is public.');
    });

  const handleCheck = () =>
    run('check', async () => {
      if (!session || !contract) throw new Error('Deploy or join a contract first.');
      const score = parseUint16('Private score', privateScore);
      const thresholdValue = parseUint16('Threshold', threshold);
      // The witness reads the score from private state, so sync any edit
      // into the encrypted local store before calling. It never leaves
      // this browser.
      const store = session.providers.privateStateProvider.forContract(contractAddress);
      const stored = await store.get(PRIVATE_STATE_ID);
      if (stored === null || stored.repaymentScore !== score) {
        await store.set(PRIVATE_STATE_ID, { repaymentScore: score });
      }
      setNotice(`Proving ${session.proving}… approve in ${session.walletName}, keep this page open.`);
      const tx = await contract.callTx.checkCreditworthiness(BigInt(thresholdValue));
      setLastTx(`tx ${tx.public.txId} · block ${tx.public.blockHeight}`);
      await readPublicState(contractAddress);
      setNotice('Done. The public boolean was updated; your score stayed private.');
    });

  return (
    <div className="min-h-screen flex items-start sm:items-center justify-center px-4 sm:px-6 py-10 sm:py-16">
      <div className="w-full max-w-lg">
        <p className="font-mono text-xs tracking-widest uppercase text-[var(--color-accent)] mb-3">
          Built on Midnight · Ledger 9
        </p>
        <h1 className="text-3xl sm:text-4xl font-semibold mb-2">Private Credit Score</h1>
        <p className="text-[var(--color-muted)] mb-8">
          Prove you clear a lending threshold, without revealing your actual score.
          Only the yes/no result goes on-chain.
        </p>

        <div className="bg-[var(--color-surface)] rounded-xl p-5 sm:p-8 flex flex-col gap-6">
          {!session && (
            <>
              <div>
                <label htmlFor="network" className="block text-sm mb-2">
                  Network
                  <span className="block text-xs text-[var(--color-muted)] mt-1">
                    Set your wallet to the same network. Preview needs no indexer
                    token; Preprod needs a Blockfrost project ID in .env.local.
                  </span>
                </label>
                <select
                  id="network"
                  value={networkId}
                  onChange={(e) => setNetworkId(e.target.value as NetworkId)}
                  className={inputClass}
                >
                  {NETWORKS.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="password" className="block text-sm mb-2">
                  Private-state password
                  <span className="block text-xs text-[var(--color-muted)] mt-1">
                    {PASSWORD_HINT}
                  </span>
                </label>
                <input
                  id="password"
                  ref={passwordRef}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                  placeholder="16+ characters, 3 character classes"
                />
              </div>

              <div className="flex flex-col gap-3">
                {wallets.length === 0 ? (
                  <div className="text-sm text-[var(--color-muted)]">
                    <p>
                      {scanDone
                        ? 'No Midnight wallet detected in this browser.'
                        : 'Looking for Midnight wallets…'}
                    </p>
                    <p className="mt-2">
                      Install{' '}
                      {KNOWN_WALLETS.map((w, i) => (
                        <span key={w.rdns}>
                          {i > 0 ? ' or ' : ''}
                          <a
                            href={w.installUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="underline text-[var(--color-verified)]"
                          >
                            {w.label}
                          </a>
                        </span>
                      ))}
                      , unlock it, set it to {networkId}, then reload this page. 1AM is
                      recommended: it proves in your browser, so there is no proof
                      server to run.
                    </p>
                  </div>
                ) : (
                  wallets.map((wallet, index) => (
                    <div key={`${wallet.rdns}-${wallet.apiVersion}`}>
                      <button
                        onClick={() => handleConnect(wallet)}
                        disabled={busy !== null}
                        className={index === 0 ? primaryClass : secondaryClass}
                      >
                        {busy === 'connect' && lastWallet?.rdns === wallet.rdns
                          ? 'Connecting…'
                          : `Connect ${wallet.name}`}
                      </button>
                      <p className="text-xs text-[var(--color-muted)] mt-1">
                        {walletHint(wallet)}
                      </p>
                    </div>
                  ))
                )}
                {pending && (
                  <button
                    onClick={handleFinish}
                    disabled={busy !== null}
                    className={primaryClass}
                  >
                    {busy === 'connect'
                      ? 'Finishing…'
                      : `Finish connecting ${pending.wallet.name}`}
                  </button>
                )}
                {/* Status inline, next to the buttons that caused it. The
                    below-card copies alone read as "click did nothing". */}
                {notice && !error && (
                  <p className="text-sm bg-white/5 rounded-md p-3" aria-live="polite">
                    {notice}
                  </p>
                )}
                {error && (
                  <div className="text-sm bg-red-400/10 rounded-md p-3 break-words" role="alert">
                    <p className="text-red-400">Error: {error.message}</p>
                    <p className="text-[var(--color-muted)] mt-1">{error.hint}</p>
                  </div>
                )}
                <p className="text-xs text-[var(--color-muted)]">
                  You need tNIGHT registered for DUST in your wallet to pay fees
                  {faucet ? (
                    <>
                      {' '}
                      — faucet:{' '}
                      <a
                        href={faucet}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-[var(--color-verified)] break-all"
                      >
                        {faucet}
                      </a>
                    </>
                  ) : null}
                  .
                </p>
              </div>
            </>
          )}

          {session && (
            <>
              <div>
                <p className="text-xs font-mono text-[var(--color-muted)] mb-1">
                  Connected · {session.walletName} · {session.networkId}
                </p>
                <p className="text-sm break-all font-mono">{session.unshieldedAddress}</p>
                <p className="text-xs text-[var(--color-muted)] mt-2">
                  Indexer: {session.indexer.source} · Proving {session.proving}
                </p>
                {session.indexer.warning && (
                  <p className="text-xs text-amber-300 bg-amber-300/10 rounded-md p-3 mt-2">
                    {session.indexer.warning}
                  </p>
                )}
                <button
                  onClick={resetConnection}
                  disabled={busy !== null}
                  className="text-xs text-[var(--color-muted)] hover:text-[var(--color-text)] mt-2 underline"
                >
                  Disconnect (DApp-side)
                </button>
              </div>

              <div className="border-t border-white/10 pt-6">
                <label htmlFor="score" className="block text-sm mb-2">
                  Your private repayment score
                  <span className="block text-xs text-[var(--color-muted)] mt-1">
                    Stored only in this browser's encrypted private state and used
                    inside the proof. It is never sent or shown on-chain.
                  </span>
                </label>
                <input
                  id="score"
                  inputMode="numeric"
                  value={privateScore}
                  onChange={(e) => setPrivateScore(e.target.value)}
                  className={inputClass}
                />
              </div>

              {!contract && (
                <>
                  <button
                    onClick={handleDeploy}
                    disabled={busy !== null}
                    className={primaryClass}
                  >
                    {busy === 'deploy' ? 'Deploying…' : 'Deploy new contract'}
                  </button>

                  <div className="border-t border-white/10 pt-6">
                    <label htmlFor="address" className="block text-sm mb-2">
                      Or join an existing contract
                    </label>
                    <input
                      id="address"
                      value={addressInput}
                      onChange={(e) => setAddressInput(e.target.value)}
                      placeholder="Contract address (64 hex characters)"
                      className={`${inputClass} text-sm mb-3`}
                    />
                    <div className="flex flex-col gap-3">
                      <button
                        onClick={handleJoin}
                        disabled={busy !== null}
                        className={secondaryClass}
                      >
                        {busy === 'join' ? 'Joining…' : 'Join contract'}
                      </button>
                      <button
                        onClick={handleRead}
                        disabled={busy !== null}
                        className={secondaryClass}
                      >
                        {busy === 'read' ? 'Reading…' : 'Read public result only'}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {contract && (
                <>
                  <div>
                    <p className="text-xs font-mono text-[var(--color-muted)] mb-1">
                      Contract · {session.networkId}
                    </p>
                    <p className="text-sm break-all font-mono">{contractAddress}</p>
                    <button
                      onClick={() => navigator.clipboard?.writeText(contractAddress)}
                      className="text-xs text-[var(--color-muted)] hover:text-[var(--color-text)] mt-2 underline"
                    >
                      Copy address
                    </button>
                  </div>

                  <div>
                    <label htmlFor="threshold" className="block text-sm mb-2">
                      Lending threshold
                      <span className="block text-xs text-[var(--color-muted)] mt-1">
                        Public input. The contract publishes only score ≥ threshold.
                      </span>
                    </label>
                    <input
                      id="threshold"
                      inputMode="numeric"
                      value={threshold}
                      onChange={(e) => setThreshold(e.target.value)}
                      className={`${inputClass} mb-3`}
                    />
                    <div className="flex flex-col gap-3">
                      <button
                        onClick={handleCheck}
                        disabled={busy !== null}
                        className={primaryClass}
                      >
                        {busy === 'check' ? 'Checking…' : 'Check creditworthiness'}
                      </button>
                      <button
                        onClick={handleRead}
                        disabled={busy !== null}
                        className={secondaryClass}
                      >
                        {busy === 'read' ? 'Reading…' : 'Re-read public result'}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {result !== null && (
                <div className="text-center py-2" aria-live="polite">
                  <p className="text-xs font-mono text-[var(--color-muted)] uppercase tracking-widest mb-1">
                    Public result
                  </p>
                  <p
                    className={`text-2xl font-semibold ${
                      result ? 'text-[var(--color-verified)]' : 'text-red-400'
                    }`}
                  >
                    Creditworthy: {String(result)}
                  </p>
                  {lastTx && (
                    <p className="text-xs font-mono text-[var(--color-muted)] mt-2 break-all">
                      {lastTx}
                    </p>
                  )}
                  <p className="text-xs text-[var(--color-muted)] mt-2">
                    Your actual score was never sent or shown.
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {notice && !error && (
          <p className="text-sm mt-6 bg-white/5 rounded-md p-3" aria-live="polite">
            {notice}
          </p>
        )}
        {error && (
          <div className="text-sm mt-6 bg-red-400/10 rounded-md p-3 break-words" role="alert">
            <p className="text-red-400">Error: {error.message}</p>
            <p className="text-[var(--color-muted)] mt-1">{error.hint}</p>
            {!session && wallets.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {lastWallet && (
                  <button
                    onClick={() => handleConnect(lastWallet)}
                    disabled={busy !== null}
                    className="border border-white/20 rounded-md px-3 py-2 text-sm hover:border-white/40 transition disabled:opacity-50"
                  >
                    Retry {lastWallet.name}
                  </button>
                )}
                {wallets
                  .filter((w) => w.rdns !== lastWallet?.rdns)
                  .map((wallet) => (
                    <button
                      key={wallet.rdns}
                      onClick={() => handleConnect(wallet)}
                      disabled={busy !== null}
                      className="border border-white/20 rounded-md px-3 py-2 text-sm hover:border-white/40 transition disabled:opacity-50"
                    >
                      Switch to {wallet.name}
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}
        <p className="text-xs text-[var(--color-muted)] mt-6">
          Test networks only (Preview / Preprod). Nothing here is deployed until you
          fund your wallet with tNIGHT, register for DUST, and approve a deploy yourself.
        </p>
      </div>
    </div>
  );
}

export default App;
