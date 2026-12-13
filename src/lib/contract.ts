import type { FoundContract } from '@midnightntwrk/midnight-js-contracts';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import type { MidnightProviders } from '@midnightntwrk/midnight-js-types';
import * as CreditScore from '../contract/managed/credit-score/contract/index.js';

/**
 * Private state: the repayment score. It is encrypted with the user's
 * private-state password and kept in this browser's IndexedDB only.
 * The witness below is the only place it is read, inside the proof.
 */
export type CreditScorePrivateState = { readonly repaymentScore: number };

export type CreditScoreCircuits = 'checkCreditworthiness';

export const PRIVATE_STATE_ID = 'creditScorePrivateState';

export type CreditScoreProviders = MidnightProviders<
  CreditScoreCircuits,
  typeof PRIVATE_STATE_ID,
  CreditScorePrivateState
>;

// findDeployedContract returns this; deployContract returns this plus
// private deploy data.
export type CreditScoreContract = FoundContract<
  CreditScore.Contract<CreditScorePrivateState>
>;

const witnesses: CreditScore.Witnesses<CreditScorePrivateState> = {
  getRepaymentScore: ({ privateState }) => [
    privateState,
    BigInt(privateState.repaymentScore),
  ],
};

export const compiledCreditScore = CompiledContract.make(
  'credit-score',
  CreditScore.Contract<CreditScorePrivateState>,
).pipe(
  CompiledContract.withWitnesses(witnesses),
  // The browser fetches keys/, zkir/ and compiler/ from the base URL given
  // to FetchZkConfigProvider (public/credit-score/), not from this value;
  // the contract type still requires an asset path.
  CompiledContract.withCompiledFileAssets('/credit-score'),
);

export const ledger = CreditScore.ledger;
