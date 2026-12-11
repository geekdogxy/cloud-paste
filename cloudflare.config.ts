import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './src/worker.js' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'cloud-paste',
    entrypoint,
    compatibilityDate: '2026-12-01',
    domains: ['cp.dog0.fun'],
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    env: {
      DB: bindings.d1({ id: '100d901d-1a3a-46de-a532-066ee8dc0f8f' }),
      BUCKET: bindings.r2({ name: 'cloud-paste-files' }),
      ADMIN_PASSWORD: bindings.secret(),
    },
    triggers: [triggers.scheduled({ schedule: '0 * * * *' })],
  },
});
