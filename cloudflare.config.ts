import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './src/worker.js' with { type: 'cf-worker' };

// Preview 与 Production 复用同一套绑定（同一个 D1 / R2 / 密码）
export default defineConfig(({ isPreview }) => ({
  worker: {
    name: 'cloud-paste',
    entrypoint,
    compatibilityDate: '2026-12-01',
    previewUrls: true, // Preview 通过 <branch>-cloud-paste.<subdomain>.workers.dev 访问
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    env: {
      DB: bindings.d1({ id: '100d901d-1a3a-46de-a532-066ee8dc0f8f' }),
      BUCKET: bindings.r2({ name: 'cloud-paste-files' }),
      ADMIN_PASSWORD: bindings.secret(),
    },
    // 自定义域名和 Cron 只给 Production（Preview 上传不支持 triggers）
    ...(!isPreview && {
      domains: ['cp.dog0.fun'],
      triggers: [triggers.scheduled({ schedule: '0 * * * *' })],
    }),
  },
}));
