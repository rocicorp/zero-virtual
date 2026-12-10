import {getRequestListener} from '@hono/node-server';
import {fileURLToPath} from 'node:url';
import {defineConfig, loadEnv, type ViteDevServer} from 'vite';
import solid from '@solidjs/vite-plugin';

// The stack (postgres, zero-cache, API handlers, .env) is shared with the
// React demo and lives in demo/shared — load env from there so the two
// demos can't drift apart.
const sharedDir = fileURLToPath(new URL('../shared', import.meta.url));

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, sharedDir, '');
  Object.assign(process.env, env);

  const apiPlugin = {
    name: 'api-server',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api')) {
          return next();
        }
        void getRequestListener(async request => {
          const {app} = await import('../shared/api/index.ts');
          return await app.fetch(request, process.env);
        })(req, res);
      });
    },
  };

  return {
    envDir: sharedDir,
    plugins: [solid(), apiPlugin],
    resolve: {
      alias: {
        '@rocicorp/zero-virtual/solid2': new URL(
          '../../src/solid2/index.ts',
          import.meta.url,
        ).pathname,
      },
    },
    // Off the other demos' ports so the dev servers can run side by side.
    server: {port: 5373},
  };
});
