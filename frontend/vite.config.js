import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'
import tailwindcss from '@tailwindcss/vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  base: process.env.VITE_BASE_PATH || "scalemaxxing",
  resolve: {
    alias: {
      '@lexer': path.resolve(__dirname, '../lexer'),
      '@parser': path.resolve(__dirname, '../parser'),
      '@semantic': path.resolve(__dirname, '../semantic'),
      '@cst': path.resolve(__dirname, '../cst'),
    },
  },
  server: {
    fs: {
      allow: ['..'],
    },
  },
})
