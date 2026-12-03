// lex-space makes a P-256 key for each space credential through @noble, which
// needs a synchronous crypto.getRandomValues and reads globalThis.crypto when
// its module loads. Hermes may not provide one, so expo-crypto's native
// generator fills the gap. index.js imports this before anything else; where
// the runtime already has Web Crypto (the browser), nothing is replaced.
import { getRandomValues } from 'expo-crypto';

const g = globalThis as { crypto?: { getRandomValues?: unknown } };
if (typeof g.crypto?.getRandomValues !== 'function') {
  g.crypto = { ...(g.crypto ?? {}), getRandomValues };
}
