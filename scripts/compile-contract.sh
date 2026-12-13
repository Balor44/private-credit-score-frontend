#!/bin/sh
# Regenerate managed contract + ZK assets (binary keys/zkir are not in git).
set -e
compact compile +0.37.0 src/contract/credit-score.compact src/contract/managed/credit-score
mkdir -p public/credit-score
cp -R src/contract/managed/credit-score/keys src/contract/managed/credit-score/zkir src/contract/managed/credit-score/compiler public/credit-score/
