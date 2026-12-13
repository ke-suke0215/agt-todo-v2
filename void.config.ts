import { defineConfig } from 'void/config';

export default defineConfig({
  target: 'cloudflare',
  head: { title: 'Ticket Desk', htmlAttrs: { lang: 'ja' } },
  auth: {},
  worker: { compatibility_date: '2026-11-01' },
  cloudflare: {
    name: 'agt-todo-v2',
    workers_dev: true,
    preview_urls: true,
    routes: [],
    d1_databases: [{
      binding: 'DB',
      database_name: 'agt-todo-v2-db',
      database_id: '12a23696-d241-429e-88be-25f630d2f448',
      migrations_dir: 'db/migrations',
    }],
  },
});
