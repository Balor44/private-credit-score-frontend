import { CompiledContract } from '@midnight-ntwrk/compact-js';

const contractModule = await import('../contract/compiled/contract/index.js');

export function buildCompiledContract(getPrivateScore: () => bigint) {
  const witnesses = {
    getRepaymentScore: (context: any) => {
      return [context.privateState, getPrivateScore()];
    },
  };

  return CompiledContract.make('private-credit-score', contractModule.Contract).pipe(
    CompiledContract.withWitnesses(witnesses),
    CompiledContract.withCompiledFileAssets('/contract/compiled'),
  );
}
