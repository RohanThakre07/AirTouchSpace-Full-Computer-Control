import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    // Relative base so `index.html` references `./assets/...` instead of
    // `/assets/...`. Required for the Flutter WebView, which loads the page
    // from a `file://` URL — an absolute `/assets/...` reference there
    // resolves to a non-existent filesystem root path.
    base: './',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      // ES modules don't work from file:// URLs in WebView2.
      // Use IIFE format which works without modules.
      target: 'es2020',
      modulePreload: {
        polyfill: false,
      },
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
        },
        output: {
          // IIFE format works from file:// without module issues
          format: 'iife',
          name: 'AirTouchApp',
          entryFileNames: 'assets/[name].js',
          chunkFileNames: 'assets/[name].js',
          assetFileNames: 'assets/[name].[ext]',
          // Don't externalize React - bundle everything
        },
      },
      // Don't split chunks - single file is easier for file://
      cssCodeSplit: false,
      // Don't add type="module" to script tags
      manifest: false,
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
