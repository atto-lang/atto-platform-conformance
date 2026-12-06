#!/usr/bin/env bash
# Provider smoke test only; no protocol, known-answer, FIPS or backend certification.
set -euo pipefail
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
openssl version
printf '%s' 'Atto public qualification message v1' > message
printf '%s' 'Atto changed qualification message v1' > changed
for alg in ML-KEM-768 ML-KEM-1024; do
  openssl genpkey -algorithm "$alg" -out private.pem
  openssl pkey -in private.pem -pubout -out public.pem
  openssl genpkey -algorithm "$alg" -out wrong.pem
  openssl pkeyutl -encap -pubin -inkey public.pem -out ciphertext -secret shared
  openssl pkeyutl -decap -inkey private.pem -in ciphertext -secret recovered
  test "$(wc -c < shared)" -eq 32
  cmp -s shared recovered
  openssl pkeyutl -decap -inkey wrong.pem -in ciphertext -secret wrong-shared
  test "$(wc -c < wrong-shared)" -eq 32
  if cmp -s shared wrong-shared; then echo 'unexpected equal secret' >&2; exit 1; fi
  printf '%s\n' "$alg roundtrip and wrong-key separation PASS"
done
for alg in ML-DSA-65 ML-DSA-87; do
  openssl genpkey -algorithm "$alg" -out private.pem
  openssl pkey -in private.pem -pubout -out public.pem
  openssl genpkey -algorithm "$alg" -out wrong.pem
  openssl pkey -in wrong.pem -pubout -out wrong-public.pem
  openssl pkeyutl -sign -rawin -inkey private.pem -in message -out signature
  openssl pkeyutl -verify -rawin -pubin -inkey public.pem -in message -sigfile signature
  if openssl pkeyutl -verify -rawin -pubin -inkey public.pem -in changed -sigfile signature; then exit 1; fi
  if openssl pkeyutl -verify -rawin -pubin -inkey wrong-public.pem -in message -sigfile signature; then exit 1; fi
  printf '%s\n' "$alg signature and two negative controls PASS"
done
