import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, lazyPlugins } from 'vite-plus';

export default defineConfig(() => ({
    lint: {
        ignorePatterns: [
            'public/**',
            'bootstrap/ssr/**',
            'storage/**',
            'target/**',
            'dist/**',
            'gen/schemas/**',
            'src-tauri/gen/schemas/**',
        ],
        options: { denyWarnings: true, typeAware: true, typeCheck: true },
    },
    fmt: {
        printWidth: 120,
        tabWidth: 4,
        singleQuote: true,
        ignorePatterns: [
            '**/*.md',
            'resources/views/**',
            'dist/**',
            'gen/schemas/**',
            'src-tauri/gen/schemas/**',
            'src-tauri/target/**',
        ],
    },
    plugins: lazyPlugins(() => [react(), tailwindcss()]),
    build: {
        outDir: 'dist',
        emptyOutDir: true,
    },
    server: {
        host: 'localhost',
        port: 1420,
        strictPort: true,
        watch: { ignored: ['**/storage/**', '**/target/**'] },
    },
}));
