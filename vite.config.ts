import { defineConfig } from 'vite'

export default defineConfig({
  // Keep local player data and Worker secrets out of Vite's static file server.
  server: {
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/.cache/**',
        '**/.wrangler/**',
        '.dev.vars*',
        '*.sqlite*',
      ],
    },
  },
  // Server-only releases must also invalidate the previous browser build.
  build: {
    rollupOptions: { output: { entryFileNames: `assets/[name]-[hash]-${Date.now().toString(36)}.js` } },
  },
  plugins: [
    {
      name: 'haven-version',
      generateBundle(_, bundle) {
        const entry = Object.values(bundle).find((file) => file.type === 'chunk' && file.isEntry)
        if (!entry) this.error('Missing game entry point')
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ version: entry.fileName }),
        })
      },
    },
  ],
})
