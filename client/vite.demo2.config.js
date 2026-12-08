import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Demo build, second design: sidebar layout and action lists.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  define: { 'import.meta.env.VITE_DEMO': JSON.stringify('1'), 'import.meta.env.VITE_UI': JSON.stringify('2') },
  build: { outDir: 'dist-demo2', emptyOutDir: true },
});
