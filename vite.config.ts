/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 2000 },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/spatial/**', 'src/grid/**', 'src/geometry/**', 'src/occupancy/**', 'src/simulation/**', 'src/temporal/**', 'src/inspector/inspect.ts'],
      exclude: ['src/spatial/types.ts'],
    },
  },
});
