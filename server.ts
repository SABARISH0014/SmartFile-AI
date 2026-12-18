import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createBackendApp } from './backend/server.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const port = Number(process.env.PORT || 3000);
  const isLocalDesktopServer = process.env.SMARTFILE_DESKTOP === 'true';

  const workspaceDir = isLocalDesktopServer
    ? path.join(os.homedir(), 'SmartFileAI_Workspace')
    : path.join(os.tmpdir(), 'smartfile-ai-preview-sandbox');

  const dataDir = isLocalDesktopServer
    ? path.join(os.homedir(), '.smartfile-ai')
    : path.join(__dirname, '.smartfile-data');

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });

  const ctx = createBackendApp({
    dbPath: path.join(dataDir, 'smartfile.db'),
    schemaPath: path.join(__dirname, 'database', 'schema.sql'),
    baseWorkspaceDir: workspaceDir,
    appInstallDir: __dirname,
    mode: isLocalDesktopServer ? 'desktop' : 'sandbox',
  });

  const app = ctx.app;

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`SmartFile AI running at http://localhost:${port} (${ctx.mode} mode)`);
  });

  const shutdown = async () => {
    await ctx.monitor.stopAll();
    ctx.db.close();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start SmartFile AI server:', err);
  process.exit(1);
});
