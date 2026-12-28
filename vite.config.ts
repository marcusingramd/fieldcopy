import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2}'],
        globIgnores: ['**/*.{onnx,wasm}'],
        // The decoder's models and runtime are large, so they are kept from the first time it is used.
        runtimeCaching: [
          {
            urlPattern: /\/assets\/[^/]+\.(?:onnx|wasm)$/,
            handler: 'CacheFirst',
            options: { cacheName: 'decoder', expiration: { maxEntries: 8 } },
          },
        ],
      },
      manifest: {
        name: 'Fieldcopy: Learn Morse Code',
        short_name: 'Fieldcopy',
        description: 'Learn to copy Morse code by ear.',
        display: 'standalone',
        background_color: '#14382E',
        theme_color: '#14382E',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  assetsInclude: ['**/*.onnx'],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1000 },
})
