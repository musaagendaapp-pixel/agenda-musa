import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'icon.svg', 'apple-touch-icon.png'],
      workbox: {
        maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        globIgnores: ['**/documents-*.js', '**/supabase-*.js'],
        // O Firebase Authentication usa /__/auth/* para concluir o login
        // Google. Essas rotas nunca podem receber o index.html do PWA.
        navigateFallbackDenylist: [/^\/__\//],
        cleanupOutdatedCaches: true,
      },
      manifest: {
        name: 'Musa Agenda',
        short_name: 'Musa Agenda',
        description: 'Agendamento Online de Estética e Beleza',
        theme_color: '#db2777',
        background_color: '#fdf2f8',
        display: 'standalone',
        icons: [
          {
            src: 'icon.svg',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any'
          },
          {
            src: 'icon.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any'
          },
          {
            src: 'icon.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'maskable'
          }
        ]
      }
    })
  ],
  server: {
    port: 5173,
    strictPort: false,
    open: true,
    host: true,
    cors: true,
    hmr: {
      overlay: true
    },
    watch: {
      usePolling: true,
      interval: 500
    }
  },
  preview: {
    port: 4173,
    strictPort: false,
    host: true
  },
  build: {
    // O código legado contém diagnósticos detalhados de autenticação e dados
    // operacionais. Eles ajudam durante o desenvolvimento, mas não devem ser
    // expostos no console da versão publicada.
    esbuild: {
      drop: ['console', 'debugger']
    },
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('firebase')) return 'firebase';
          if (id.includes('@supabase')) return 'supabase';
          if (id.includes('jspdf') || id.includes('html2canvas')) return 'documents';
          if (id.includes('framer-motion')) return 'motion';
          if (id.includes('lucide-react')) return 'icons';
          if (id.includes('date-fns')) return 'dates';
          if (id.includes('react')) return 'react';
          return undefined;
        }
      }
    }
  }
})
