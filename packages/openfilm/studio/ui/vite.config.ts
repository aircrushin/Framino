import { thirdPartyNotices } from '../../../../scripts/third-party.mjs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

/* Studio's editor: built once into dist/ and served by Studio's own server (studio/server/server.mjs) */
export default defineConfig({
  root: __dirname,
  plugins: [react(), tailwind(), {
    // Render with Node before minification: the native pages embed runtime functions via toString().
    name: 'framino-motion-pages',
    resolveId(id) { if (id === 'virtual:framino-motion') return '\0' + id; },
    async load(id) {
      if (id !== '\0virtual:framino-motion') return;
      const base = new URL('../../../../skills/framino-launch/', import.meta.url);
      const { motionAdapter } = await import(new URL('motion.mjs', base).href);
      const pages = motionAdapter.registry.map((def: { id: string }) => ({
        ...def, landscape: motionAdapter.render({ id: def.id }), portrait: motionAdapter.render({ id: def.id, aspectRatio: '9:16' }),
      }));
      return `export default ${JSON.stringify(pages)}`;
    },
  }, thirdPartyNotices(__dirname, fileURLToPath(new URL('../..', import.meta.url)), 'studio')],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', sourcemap: false },
});
