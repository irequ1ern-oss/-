import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const hosted = process.env.ACCOUNT_HOSTED === '1';
const account = hosted
  ? '/account/'
  : process.env.ACCOUNT_URL ||
    'https://requiem-api-production.up.railway.app/account/';
if (!hosted && new URL(account).protocol !== 'https:')
  throw Error('ACCOUNT_URL requires HTTPS');

const destination = account
  .replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;');

// Old installed clients may still control the root scope. Retire only that scope's
// Workbox precache; encrypted account snapshots and browser journals live separately.
const gateway: Plugin = {
  name: 'requiem-gateway',
  transformIndexHtml(html, ctx) {
    return ctx.path === '/index.html'
      ? html.replaceAll('__GATEWAY__', destination)
      : html;
  },
  generateBundle() {
    const redirect = readFileSync(resolve('index.html'), 'utf8').replaceAll(
      '__GATEWAY__',
      destination,
    );
    for (const name of ['404.html', 'preview/index.html', 'preview/app.html'])
      this.emitFile({ type: 'asset', fileName: name, source: redirect });
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  const scope = self.registration.scope;
  await Promise.all((await caches.keys()).filter(k => k.startsWith('workbox-precache-') && k.endsWith(scope)).map(k => caches.delete(k)));
  await self.clients.claim();
  for (const tab of await self.clients.matchAll({type:'window'})) {
    if (tab.url.startsWith(scope) && !new URL(tab.url).pathname.startsWith('/account/')) await tab.navigate(scope);
  }
  await self.registration.unregister();
})()));
`,
    });
  },
};
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  publicDir: false,
  build: {
    manifest: hosted,
    rolldownOptions: {
      input: hosted
        ? {
            main: resolve('index.html'),
            account: resolve('account/index.html'),
          }
        : resolve('index.html'),
    },
  },
  plugins: [preact(), gateway],
});
