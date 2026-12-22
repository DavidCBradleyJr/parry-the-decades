import { defineConfig } from 'vite';
import { models } from './plugins/models.ts';
import { share } from './plugins/share.ts';

export default defineConfig({
  base: './',
  plugins: [models(), share()],
  // public/ holds only the character models, which the build packs into scripts.
  build: { copyPublicDir: false, target: 'es2022', chunkSizeWarningLimit: 1200 },
});
