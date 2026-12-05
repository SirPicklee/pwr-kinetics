import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative asset paths so the build also works from a GitHub Pages sub-path.
  base: './',
  build: {
    // React + Recharts make one ~700 kB chunk (~205 kB gzipped); splitting it would not
    // reduce what a visitor downloads, so the warning threshold is raised instead.
    chunkSizeWarningLimit: 800,
  },
});
