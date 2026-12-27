import { defineConfig } from 'vite'
export default defineConfig({
  clearScreen: false,
  build: {
    rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom/client'], xlsx: ['fflate'] } } },
  },
  server: { watch: { ignored: ['**/src-tauri/**', '**/.build/**'] } },
})
