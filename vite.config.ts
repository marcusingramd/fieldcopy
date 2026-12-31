import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/** The date of the last change and its commit, such as 2026.12.30 (a1b2c3d). */
function version() {
  try {
    const [date, commit] = execSync('TZ=UTC git log -1 --date=format-local:%Y.%m.%d --format="%cd %H"')
      .toString()
      .split(' ')
    return `${date} (${commit.slice(0, 7)})`
  } catch {
    return 'unknown'
  }
}

export default defineConfig(({ mode }) => ({
  base: './',
  define: { 'import.meta.env.VITE_VERSION': JSON.stringify(version()) },
  plugins: [
    react(),
    // The app has its files with it.
    mode !== 'app' &&
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'licenses.txt'],
        workbox: {
          globPatterns: ['**/*.{js,css,html,woff2}'],
          navigateFallbackDenylist: [/\.txt$/],
          // Fonts for alphabets that the app does not use are left out.
          globIgnores: ['**/*.{onnx,wasm}', '**/land-fine-*.js', '**/city-table-*.js', '**/*{cyrillic,vietnamese}*'],
          // The decoder's and the forecast's files are large, so they are kept from the first time it is used.
          runtimeCaching: [
            {
              urlPattern: /\/assets\/(?:[^/]+\.(?:onnx|wasm|bin)|(?:land-fine|city-table)-[^/]+\.js)$/,
              handler: 'CacheFirst',
              options: { cacheName: 'decoder', expiration: { maxEntries: 12 } },
            },
          ],
        },
        manifest: {
          name: 'Fieldcopy: Morse Code',
          short_name: 'Fieldcopy',
          description: 'Decode, send and practice Morse code.',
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
  resolve: {
    alias: {
      '#platform': fileURLToPath(new URL(`./src/platform/${mode === 'app' ? 'app' : 'web'}.ts`, import.meta.url)),
    },
  },
  assetsInclude: ['**/*.onnx'],
  worker: { format: 'es' },
  build: {
    chunkSizeWarningLimit: 1000,
    ...(mode === 'app' && { outDir: 'dist-app', rolldownOptions: { input: 'app.html' } }),
  },
}))
