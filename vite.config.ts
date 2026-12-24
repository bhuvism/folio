import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API = 'http://localhost:8787'; // wrangler dev

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Inlined fonts would be blocked by the Content-Security-Policy in public/_headers.
  build: { assetsInlineLimit: 0 },
  server: {
    port: 5180,
    strictPort: true,
    // The API only accepts requests from its own origin, so the proxy presents that one.
    proxy: { '/api': { target: API, changeOrigin: true, configure: (proxy) => proxy.on('proxyReq', (req) => { if (req.getHeader('origin')) req.setHeader('origin', API); }) } },
  },
});
