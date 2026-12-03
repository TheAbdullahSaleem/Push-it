import { defineConfig } from 'vite';

// `vite build --mode web` (npm run build:web) builds a version for GitHub Pages
// or any other host: the CrazyGames SDK tag is removed, because the SDK
// sitelocks the game to CrazyGames domains. The normal build keeps it.
const stripCrazyGamesSdk = (standalone) => ({
  name: 'strip-crazygames-sdk',
  transformIndexHtml(html) {
    if (!standalone) return html;
    return html
      .replace(/\s*<!-- CrazyGames HTML5 SDK[^>]*-->/, '')
      .replace(/\s*<script src="https:\/\/sdk\.crazygames\.com\/[^"]+"><\/script>/, '');
  },
});

// base: './' keeps every asset path relative, which CrazyGames requires
// (and which also makes the build work under a GitHub Pages sub-path).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [stripCrazyGamesSdk(mode === 'web')],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2019',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    reportCompressedSize: true,
  },
  server: {
    host: true,
    port: 5173,
  },
}));
