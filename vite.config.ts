import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [],
      manifest: {
        name: 'SOCADEL Smart Planner',
        short_name: 'SOCADEL Planner',
        description: 'Programmes de rationnement électrique clairs et vérifiables.',
        lang: 'fr',
        theme_color: '#f5f7fb',
        background_color: '#f5f7fb',
        display: 'standalone',
        start_url: '/',
        icons: []
      }
    })
  ]
});
