import path from 'node:path'
import { mergeConfig } from 'vite'
import base from './vite.config.ts'

/** The demo video's page (src/demo), kept out of the app's own build. */
export default mergeConfig(base, {
  build: {
    outDir: 'dist-demo',
    rolldownOptions: { input: path.resolve(import.meta.dirname, 'demo.html') },
  },
})
