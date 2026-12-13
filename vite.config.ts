import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    // Vite's dev server pre-bundles dependencies, which breaks the start-up
    // order of these WebAssembly packages (Ledger 9 / onchain runtime v4).
    // Excluding them keeps it intact — see the Midnight browser-DApp guide.
    exclude: [
      '@midnightntwrk/ledger-v9',
      '@midnightntwrk/onchain-runtime-v4',
    ],
  },
});
