import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { build } from 'esbuild'

// Production writes tour-runtime.js after the build; in dev, bundle it on request
// so Preview and Export work under `npm run dev` too.
const tourRuntime: Plugin = {
  name: 'archtour-runtime-dev',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/tour-runtime.js', async (_req, res, next) => {
      try {
        const result = await build({ entryPoints:['src/tour-runtime.ts'], bundle:true, write:false, format:'iife', platform:'browser', target:'es2022', minify:true, legalComments:'none' })
        res.setHeader('Content-Type', 'text/javascript')
        res.end(result.outputFiles[0].text)
      } catch (error) { next(error) }
    })
  },
}
export default defineConfig({ plugins: [react(), tourRuntime], server: { host: '0.0.0.0', port: 3000, allowedHosts: true } })
