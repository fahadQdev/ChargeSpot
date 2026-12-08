import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Demo build: one self-contained HTML file with the in-browser demo backend (src/mock).
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  define: { 'import.meta.env.VITE_DEMO': JSON.stringify('1'), 'import.meta.env.VITE_UI': JSON.stringify('1') },
  build: { outDir: 'dist-demo', emptyOutDir: true },
});
