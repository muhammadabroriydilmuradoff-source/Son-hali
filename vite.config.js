import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { transform as esbuildTransform } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Minifies standalone phone companion assets copied from public/ into dist/
 * without altering the original source files in public/.
 */
function minifyPublicPhoneAssets() {
  return {
    name: 'minify-public-phone-assets',
    apply: 'build',
    async closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      for (const [file, loader] of [
        ['phone.js', 'js'],
        ['phone.css', 'css'],
      ]) {
        const target = path.join(distDir, file);
        if (!fs.existsSync(target)) continue;
        const raw = fs.readFileSync(target, 'utf8');
        const out = await esbuildTransform(raw, {
          loader,
          minify: true,
          target: loader === 'js' ? 'es2020' : undefined,
        });
        fs.writeFileSync(target, out.code, 'utf8');
      }
      // Never ship unused reference photos in production even if placed back in public/models
      const modelsDir = path.join(distDir, 'models');
      if (fs.existsSync(modelsDir)) {
        const entries = fs.readdirSync(modelsDir);
        const onlyRefImages = entries.every((e) => /^images(\s*\(\d+\))?\.jpe?g$/i.test(e));
        if (onlyRefImages && entries.length > 0) {
          fs.rmSync(modelsDir, { recursive: true, force: true });
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    minify: 'esbuild',
    cssMinify: 'esbuild',
    sourcemap: false,
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/node_modules/three/')) return 'three-vendor';
          if (norm.includes('/src/world/')) return 'world';
          if (norm.includes('/src/missions/')) return 'missions';
          if (norm.includes('/src/multimedia/')) return 'multimedia';
          return undefined;
        },
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:5174',
    },
  },
  plugins: [minifyPublicPhoneAssets()],
});
