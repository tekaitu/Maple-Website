import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defineConfig, type Plugin} from 'vite';
import minecraftSkinHandler from './api/minecraft-skin.ts';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function minecraftSkinDevPlugin(): Plugin {
  return {
    name: 'cirrus-minecraft-skin-api',
    configureServer(server) {
      server.middlewares.use('/api/minecraft-skin', (req, res) => {
        void minecraftSkinHandler(req, res);
      });
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), minecraftSkinDevPlugin()],
    resolve: {
      alias: {
        '@': rootDir,
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
