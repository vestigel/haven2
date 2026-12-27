import { defineConfig } from 'vite'

export default defineConfig({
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
