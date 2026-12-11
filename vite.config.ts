import type {Plugin} from 'vite';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import minecraftSkinHandler from './api/minecraft-skin';

const DISCORD_VERIFICATION_CONTENT = 'dh=9dc6d0cd77a0ba36c47fbdc48430e43b1f023e72';

function localApiMiddleware(): Plugin {
  return {
    name: 'cirrus-local-api',
    configureServer(server) {
      server.middlewares.use('/.well-known/discord', (_req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(DISCORD_VERIFICATION_CONTENT);
      });
      server.middlewares.use('/api/minecraft-skin', (req, res) => {
        void minecraftSkinHandler(req, res);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use('/.well-known/discord', (_req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(DISCORD_VERIFICATION_CONTENT);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localApiMiddleware()],
  server: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
    hmr: false,
    ws: false,
  },
});
