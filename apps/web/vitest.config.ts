import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    globals: true,
  },
  resolve: {
    // Los módulos de shared que NO van en el barrel (p. ej. `@ph/shared/tienda`, con node:https) se
    // importan por su ruta: el alias exacto del barrel no puede comerse esas rutas.
    alias: [
      { find: /^@ph\/shared$/, replacement: path.resolve(__dirname, '../../packages/shared/index.ts') },
      { find: /^@ph\/shared\/(.*)$/, replacement: path.resolve(__dirname, '../../packages/shared') + '/$1' },
      { find: /^@\//, replacement: path.resolve(__dirname, '.') + '/' },
    ],
  },
})
