import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// base './' lets the same build run on GitHub Pages (sub-folder) and locally.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
})
