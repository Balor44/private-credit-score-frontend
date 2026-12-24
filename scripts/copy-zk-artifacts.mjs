// FetchZkConfigProvider fetches /credit-score/{keys,zkir,compiler} at
// runtime. The compiled Compact 0.37.0 keys/zkir are binary, so they are
// stored base64 under zk-artifacts/ and materialised into public/ before
// every build/dev run. Source: Balor44/private-credit-score
// contracts/managed/credit-score (compiler 0.37.0, runtime 0.22.0),
// matching public/credit-score/compiler/contract-manifest.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'keys/checkCreditworthiness.prover',
  'keys/checkCreditworthiness.verifier',
  'zkir/checkCreditworthiness.zkir',
  'zkir/checkCreditworthiness.bzkir',
];
for (const f of files) {
  const b64 = readFileSync(join(root, 'zk-artifacts', `${f}.b64`), 'utf8');
  const out = join(root, 'public/credit-score', f);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(b64, 'base64'));
}
console.log(`ZK artifacts copied: ${files.join(', ')}`);
