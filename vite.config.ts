import { defineConfig } from 'vite'

export default defineConfig({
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
