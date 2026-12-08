import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), tailwindcss()],
    // the cavos kit ships starknet + solana code alongside stellar
    build: { chunkSizeWarningLimit: 1600 },
    server: {
      port: 5173,
      proxy: {
        '/api': env.VITE_DEV_API_PROXY || 'http://localhost:4000',
      },
    },
  };
});
