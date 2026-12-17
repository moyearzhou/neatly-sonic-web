import { execFileSync } from 'child_process';
import { defineConfig } from 'vite';
import { join } from 'path';
import vue from '@vitejs/plugin-vue';
import { version as packageVersion } from './package.json';

function buildVersion() {
  const release = process.env.SONIC_BUILD_VERSION;
  if (release) {
    if (!/^v?\d[0-9A-Za-z.+-]*$/.test(release)) throw new Error('Invalid SONIC_BUILD_VERSION');
    return release;
  }
  try {
    const revision = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return `${packageVersion}+${revision}`;
  } catch {
    // Source tarballs do not carry Git metadata.
    return packageVersion;
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue(), {
    name: 'sonic-build-version',
    transformIndexHtml: html => html.replaceAll('%SONIC_BUILD_VERSION%', buildVersion()),
  }],
  server: {
    port: 3002,
  },
  build: {
    chunkSizeWarningLimit: 600, // 设置警告阈值为600KiB
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            return id
              .toString()
              .split('node_modules/')[1]
              .split('/')[0]
              .toString();
          }
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': join(__dirname, 'src'),
    },
  },
});
