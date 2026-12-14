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
          '<body>',
          '<body><div class="no-print" style="width:fit-content;margin:max(4px,env(safe-area-inset-top)) 8px 0 auto;pointer-events:none;background:var(--color-sun);color:var(--color-deep);font:800 10px/1 system-ui,sans-serif;padding:4px 8px;border-radius:999px">DEMO · made-up data</div>',
        )
    },
  }
}

export default defineConfig({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  base: './',
  plugins: [fakeDatabase(), demoTag(), react(), tailwindcss()],
})
