import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { build } from 'esbuild'
import { buildNotices } from './notices.mjs'

const require = createRequire(import.meta.url)

const assetQueryPlugin = {
  name: 'asset-query',
  setup(buildCtx) {
    buildCtx.onResolve({ filter: /\?(raw|url)$/ }, (args) => {
      const [specifier, query] = args.path.split('?')
      const resolved = specifier.startsWith('.')
        ? path.resolve(args.resolveDir, specifier)
        : require.resolve(specifier, { paths: [args.resolveDir || process.cwd()] })
      return {
        path: resolved,
        namespace: `asset-${query}`,
      }
    })
    buildCtx.onLoad({ filter: /.*/, namespace: 'asset-raw' }, async (args) => ({
      contents: await readFile(args.path, 'utf8'),
      loader: 'text',
    }))
    buildCtx.onLoad({ filter: /.*/, namespace: 'asset-url' }, async (args) => {
      const mime = args.path.endsWith('.mjs') || args.path.endsWith('.js')
        ? 'text/javascript'
        : 'application/octet-stream'
      const base64 = (await readFile(args.path)).toString('base64')
      return {
        contents: `export default ${JSON.stringify(`data:${mime};base64,${base64}`)};`,
        loader: 'js',
      }
    })
  },
}

const worker = await build({
  entryPoints: ['src/research/research.worker.ts'],
  bundle: true,
  format: 'esm',
  write: false,
  minify: true,
  target: 'es2022',
  plugins: [assetQueryPlugin],
})

const measureWorker = await build({
  entryPoints: ['src/integrations/localMeasure.worker.ts'],
  bundle: true,
  format: 'esm',
  write: false,
  minify: true,
  target: 'es2022',
  plugins: [assetQueryPlugin],
})

const { outputFiles } = await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  format: 'iife',
  outfile: 'app.js',
  write: false,
  minify: true,
  jsx: 'automatic',
  target: 'es2022',
  resolveExtensions: ['.ts', '.tsx', '.mts', '.mjs', '.js', '.jsx', '.json'],
  loader: { '.ttf': 'dataurl' },
  plugins: [assetQueryPlugin],
  define: {
    'import.meta.env.MODE': '"public"',
    'import.meta.env.VITE_EMBEDDED_PHOTO_WORKER': JSON.stringify(worker.outputFiles[0].text),
    'import.meta.env.VITE_EMBEDDED_MEASURE_WORKER': JSON.stringify(measureWorker.outputFiles[0].text),
    'import.meta.env.VITE_APPROVED_MODEL': 'undefined',
    'import.meta.env.VITE_APPROVED_RESEARCH': '"0"',
    'import.meta.env.VITE_BIODIGITAL_EMBED_URL': 'undefined',
    'import.meta.env.VITE_REMOTE_ANALYSIS_URL': 'undefined',
    'import.meta.env.VITE_OPENEVIDENCE_EMBED_URL': 'undefined',
    'import.meta.env.VITE_OPENEVIDENCE_EMBED_AUTHORIZED': 'undefined',
    'import.meta.env': '{}',
    'import.meta.url': '"file:///Cardioscopio.html"',
    'process.env.NODE_ENV': '"production"',
  },
})
const wordmark = (await readFile('public/cardioekg-wordmark.svg')).toString('base64')
const logo = (await readFile('public/cardioekg-logo.png')).toString('base64')
const javascript = outputFiles
  .find(file => file.path.endsWith('.js'))
  .text.replaceAll('./cardioekg-wordmark.svg', () => `data:image/svg+xml;base64,${wordmark}`)
  .replace(/<\/script/gi, '<\\/script')
const css = outputFiles.find(file => file.path.endsWith('.css')).text
const mark = (await readFile('public/mark.svg')).toString('base64')
const notices = buildNotices().replace(/-->/g, '--&gt;')
const html = (await readFile('index.html', 'utf8'))
  .replace('<!doctype html>', () => `<!doctype html>\n<!--\n${notices}\n-->`)
  .replace('./mark.svg', `data:image/svg+xml;base64,${mark}`)
  .replace('./cardioekg-logo.png', () => `data:image/png;base64,${logo}`)
  .replace('</head>', () => `<style>${css}</style></head>`)
  .replace('<script type="module" src="/src/main.tsx"></script>', () => `<script>${javascript}</script>`)
await writeFile('Cardioscopio.html', html)
