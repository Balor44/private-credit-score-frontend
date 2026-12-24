import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InitialAPI } from '@midnightntwrk/dapp-connector-api';
import { classifyError, findWallets } from './wallet.ts';

function fakeWallet(rdns: string, name: string, apiVersion = '4.1.0'): InitialAPI {
  return {
    rdns,
    name,
    icon: '',
    apiVersion,
    connect: async () => {
      throw new Error('not used in tests');
    },
  };
}

describe('findWallets', () => {
  it('orders 1AM first, Lace second, unknown wallets after', () => {
    const wallets = findWallets({
      'uuid-1': fakeWallet('io.lace.wallet', 'Lace'),
      'uuid-2': fakeWallet('com.example.other', 'Other'),
      '1am': fakeWallet('com.midnight.1am', '1AM'),
    });
    assert.deepEqual(
      wallets.map((w) => w.rdns),
      ['com.midnight.1am', 'io.lace.wallet', 'com.example.other'],
    );
  });

  it('dedupes by rdns keeping the newest 4.x and drops non-4.x', () => {
    const wallets = findWallets({
      a: fakeWallet('com.midnight.1am', '1AM', '4.0.0'),
      b: fakeWallet('com.midnight.1am', '1AM', '4.1.0'),
      c: fakeWallet('io.lace.wallet', 'Lace', '3.2.0'),
    });
    assert.equal(wallets.length, 1);
    assert.equal(wallets[0].apiVersion, '4.1.0');
  });

  it('returns empty when nothing is injected', () => {
    assert.deepEqual(findWallets(undefined), []);
    assert.deepEqual(findWallets({}), []);
  });
});

describe('classifyError', () => {
  it('flags the Lace sync stall', () => {
    assert.equal(classifyError(new Error('Syncing / Check failed')).kind, 'sync');
  });

  it('flags wrong network', () => {
    assert.equal(
      classifyError(new Error('Lace is on preprod, but this page is set to preview')).kind,
      'wrong-network',
    );
  });

  it('flags rejection, proving and funds', () => {
    assert.equal(classifyError(new Error('User rejected the request')).kind, 'rejected');
    assert.equal(classifyError(new Error('proof server ECONNREFUSED 6300')).kind, 'proving');
    assert.equal(classifyError(new Error('Insufficient DUST for fees')).kind, 'funds');
  });

  it('reads DAppConnectorAPIError reasons', () => {
    assert.equal(
      classifyError({ type: 'DAppConnectorAPIError', reason: 'Wallet is still syncing' }).kind,
      'sync',
    );
  });
});
