import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The page asks for "/api/meals", and that goes to the backend. So for the browser everything is one website,
// and the login cookie only has to work there. Online, vercel.json does the same
const proxy = {
  '/api': {
    target: 'http://127.0.0.1:8001',
    changeOrigin: true,
    rewrite: (path) => path.slice('/api'.length),
  },
}

// "npm run preview" also gets the safety headers from vercel.json. So you notice here if one of them stops something.
// Not the last part, because that asks for https and your own computer has none
const { headers } = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')).headers[0]
const safe = Object.fromEntries(headers.map(({ key, value }) => [key, value.replace('; upgrade-insecure-requests', '')]))
delete safe['Strict-Transport-Security']

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy, headers: safe },
})
