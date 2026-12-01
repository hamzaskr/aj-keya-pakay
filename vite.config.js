import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const base = process.env.VITE_BASE_PATH || '/';

export default defineConfig({
  base,
  server: { host: '0.0.0.0' },
  preview: { host: '0.0.0.0' },
  plugins: [
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'fonts/OFL-Noto-Nastaliq-Urdu.txt'],
      manifest: {
        name: 'Aj Keya Pakay',
        short_name: 'Aj Keya',
        description: 'A local-first dinner companion for Pakistani households.',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'any',
        background_color: '#f7f2e9',
        theme_color: '#315b45',
        icons: [
          { src: `${base}icon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }
        ]
      },
      workbox: {
        navigateFallback: `${base}index.html`,
        globPatterns: ['**/*.{html,js,css,svg,webmanifest,woff2,txt}'],
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false
      },
      devOptions: { enabled: false }
    })
  ],
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2020'
  }
});
