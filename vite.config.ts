import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalizedId = id.replace(/\\/g, '/');
            if (!normalizedId.includes('node_modules')) {
              if (normalizedId.endsWith('/src/utils/iconRegistry.ts')) {
                return 'icon-catalog';
              }
              if (
                normalizedId.endsWith('/src/utils/accountingEngine.ts') ||
                normalizedId.includes('/src/utils/accounting/') ||
                normalizedId.endsWith('/src/categoryHierarchy.ts') ||
                normalizedId.endsWith('/src/utils/anomalyDetection.ts')
              ) {
                return 'core-finance-engine';
              }
              return undefined;
            }
            if (
              normalizedId.includes('/react/') ||
              normalizedId.includes('/react-dom/') ||
              normalizedId.includes('/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (normalizedId.includes('recharts') || normalizedId.includes('victory-vendor')) return 'vendor-recharts';
            if (normalizedId.includes('/d3') || normalizedId.includes('d3-')) return 'vendor-d3';
            if (normalizedId.includes('write-excel-file')) return 'vendor-excel';
            if (normalizedId.includes('jspdf')) return 'vendor-jspdf';
            if (normalizedId.includes('html2canvas')) return 'vendor-html2canvas';
            if (normalizedId.includes('pdfjs-dist')) return 'vendor-pdfjs';
            if (normalizedId.includes('lucide-react')) return 'vendor-icons';
            if (normalizedId.includes('motion') || normalizedId.includes('framer-motion')) return 'vendor-motion';
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
