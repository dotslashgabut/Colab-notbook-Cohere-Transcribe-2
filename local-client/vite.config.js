import { defineConfig, loadEnv } from 'vite';

// Alternative to `npm start` (Express): run `npm run vite`
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = (env.COLAB_API_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (env.COLAB_API_KEY || '').trim();
  const port = Number(env.PORT || 3000);

  return {
    root: 'public',
    server: {
      host: env.HOST || '127.0.0.1',
      port,
      strictPort: false, // automatically tries 3001, 3002, ... if 3000 is busy
      proxy: target
        ? {
            '/api': {
              target,
              changeOrigin: true,
              secure: true,
              rewrite: (p) => p.replace(/^\/api/, ''),
              configure: (proxy) => {
                proxy.on('proxyReq', (proxyReq) => {
                  if (apiKey) proxyReq.setHeader('X-API-Key', apiKey);
                });
              },
            },
          }
        : undefined,
    },
  };
});
