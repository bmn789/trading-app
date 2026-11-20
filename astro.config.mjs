// @ts-check
import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import react from '@astrojs/react';
import vercel from '@astrojs/vercel'


// https://astro.build/config
export default defineConfig({
    integrations: [tailwind(), react(), vercel()],
    server: {
        port: 3000
    },
    vite: {
        server: {
            proxy: {
                '/groww-api': {
                    target: 'https://api.groww.in',
                    changeOrigin: true,
                    secure: false,
                    rewrite: (p) => p.replace(/^\/groww-api/, ''),
                    // Make the request look like the old server-side call: no browser Origin/Referer.
                    configure: (proxy) => {
                        proxy.on('proxyReq', (proxyReq) => {
                            proxyReq.removeHeader('origin');
                            proxyReq.removeHeader('referer');
                        });
                    },
                },
            },
        },
    },
    output: 'server',
    devToolbar: {
        enabled: false
    },
    adapter: vercel(),
});
