import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
    // index.html uses %PRODUCT_NAME%, filled from VITE_PRODUCT_NAME (default AutoGarage).
    const productName = loadEnv(mode, process.cwd(), 'VITE_').VITE_PRODUCT_NAME || 'AutoGarage';
    return {
        plugins: [
            react(),
            { name: 'product-name', transformIndexHtml: (html) => html.split('%PRODUCT_NAME%').join(productName) },
        ],
        server: {
            port: 5173,
            proxy: {
                '/api': {
                    target: 'http://localhost:9014',
                    changeOrigin: true,
                },
            },
        },
    };
});
