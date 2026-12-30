import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

// Strict CSP for the packaged app. Frames are held to this computer by main (page-picker.ts), which
// can also send a clicked link to the browser; a rule here would leave a blocked page in its place. Dev skips it because Vite's HMR needs inline scripts.
const csp = (): Plugin => ({
  name: 'harness-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      '<head>',
      `<head>\n    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: nino-media:; media-src 'self' blob: data: nino-media:; connect-src 'self'; frame-src http: https:; object-src 'none'; base-uri 'none'" />`,
    ),
})

export default defineConfig({
  main: {
    // Only `dependencies` are externalized; @harness/core and friends are devDependencies and get bundled.
    build: { externalizeDeps: true },
  },
  preload: {
    // One file each: a sandboxed preload can't load a second one.
    build: { externalizeDeps: true, rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts'), quick: resolve(__dirname, 'src/preload/quick.ts'), panel: resolve(__dirname, 'src/preload/panel.ts') } } },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/renderer/index.html'), quick: resolve(__dirname, 'src/renderer/quick.html'), panel: resolve(__dirname, 'src/renderer/panel.html') } } },
    plugins: [react(), csp()],
  },
})
