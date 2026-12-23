import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = process.env.VITE_API_PROXY || 'http://localhost:4000';
export default defineConfig({
  plugins: [react()],
  build: { sourcemap: false, chunkSizeWarningLimit: 600 },
  server: { proxy: { '/api': api, '/socket.io': { target: api, ws: true } } },
});
