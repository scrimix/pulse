import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 4317, strictPort: true, host: true },
});
