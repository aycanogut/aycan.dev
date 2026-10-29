import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { devScene } from './src/dev/integration.ts';

// https://astro.build/config
export default defineConfig({
  site: 'https://www.aycan.dev',
  output: 'static',
  integrations: [sitemap(), devScene()],
  vite: {
    plugins: [tailwindcss()],
  },
});
