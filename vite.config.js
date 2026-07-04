import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the built site works whether served from a domain root
// or a GitHub Pages project subpath (e.g. /tuner/).
// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
});
