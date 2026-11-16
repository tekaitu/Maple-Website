import type {Plugin} from 'vite';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import minecraftSkinHandler from './api/minecraft-skin';

function localApiMiddleware(): Plugin {
  return {
    name: 'cirrus-local-api',
    configureServer(server) {
      server.middlewares.use('/api/minecraft-skin', (req, res) => {
        void minecraftSkinHandler(req, res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localApiMiddleware()],
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
});
