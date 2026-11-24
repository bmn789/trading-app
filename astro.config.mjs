// @ts-check
import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import react from '@astrojs/react';
import vercel from '@astrojs/vercel'

// https://astro.build/config
export default defineConfig({
    integrations: [tailwind(), react()],
    server: {
        port: 3000,
        host: true
    },
    output: 'server',
    devToolbar: {
        enabled: false
    },
    adapter: vercel(),
});
