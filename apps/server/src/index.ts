import { buildServer } from './app.js';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '127.0.0.1';

async function main() {
  const { app } = await buildServer({ logger: true });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: PORT, host: HOST });
  console.log(`\n🎵 Tunesync 本地服务已启动: http://${HOST}:${PORT}\n`);
}

main().catch((err) => {
  console.error('Failed to start Tunesync server:', err);
  process.exit(1);
});
