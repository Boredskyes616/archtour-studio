import { build } from 'esbuild'
import { mkdir } from 'node:fs/promises'
await mkdir('dist',{recursive:true})
await build({
  entryPoints:['src/tour-runtime.ts'],
  outfile:'dist/tour-runtime.js',
  bundle:true,
  minify:true,
  format:'iife',
  platform:'browser',
  target:'es2022',
  sourcemap:false,
  legalComments:'none'
})
console.log('Built standalone ArchTour visitor runtime.')
