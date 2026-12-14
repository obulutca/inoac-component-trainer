// Runs the real app against made-up data (tools/harness/fake), never the real database.
// Start: node node_modules/vite/bin/vite.js --config tools/harness/vite.fake.config.ts --port 5174
// Live demo: the deploy workflow builds it into dist/demo -> https://obulutca.github.io/inoac-component-trainer/demo/
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const fake = fileURLToPath(new URL('./fake/supabase.ts', import.meta.url))

function fakeDatabase(): Plugin {
  return {
    name: 'fake-database',
    enforce: 'pre',
    resolveId(source, importer) {
      if (importer && /[\\/]src[\\/]/.test(importer) && /^\.{1,2}\/(lib\/)?supabase$/.test(source)) return fake
      return null
    },
  }
}

// A small "DEMO" tag, so nobody takes the made-up data for the real thing.
function demoTag(): Plugin {
  return {
    name: 'demo-tag',
    transformIndexHtml(html) {
      return html
        .replace(/<title>[^<]*<\/title>/, '<title>DEMO · Component Trainer</title>')
        .replace(
          '</body>',
          '<div style="position:fixed;top:8px;right:8px;z-index:100;pointer-events:none;background:#f5b400;color:#241a00;font:800 12px/1 system-ui,sans-serif;padding:6px 10px;border-radius:999px">DEMO · made-up data</div></body>',
        )
    },
  }
}

export default defineConfig({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  base: './',
  plugins: [fakeDatabase(), demoTag(), react(), tailwindcss()],
})
