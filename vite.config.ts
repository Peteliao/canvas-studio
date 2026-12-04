import { defineConfig } from 'vite';

// 每次构建生成新的 buildId，用于同源 version.json 静默检测前端更新
const buildId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export default defineConfig({
    base: './',
    define: {
        __APP_BUILD_ID__: JSON.stringify(buildId)
    },
    plugins: [{
        name: 'emit-version-manifest',
        generateBundle() {
            this.emitFile({
                type: 'asset',
                fileName: 'version.json',
                source: JSON.stringify({ buildId })
            });
        }
    }],
    build: {
        outDir: 'dist',
        target: 'es2020'
    }
});
