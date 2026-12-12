import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // The intelligence worker lazy-loads TensorFlow.js, so worker output must allow code splitting.
  worker: { format: 'es' },
  test: { environment: 'jsdom', setupFiles: ['./src/test-setup.ts'], globals: true },
})
