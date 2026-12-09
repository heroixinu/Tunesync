import { buildServer } from './app.js';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '127.0.0.1';

async function main() {
  const { app, authManager } = await buildServer({ logger: true });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: PORT, host: HOST });
  console.log(`\n🎵 Tunesync 服务已启动: http://${HOST}:${PORT}`);
  if (authManager.isAuthEnabled()) {
    console.log(
      `🔒 访问密码保护已开启${authManager.isManagedByEnv() ? '（由环境变量 TUNESYNC_PASSWORD 管理）' : ''}\n`,
    );
  } else if (HOST === '0.0.0.0' || HOST === '::') {
    console.log(
      `⚠️  当前监听在 ${HOST} 且尚未开启访问密码，如部署在公有云建议设置环境变量 TUNESYNC_PASSWORD 或在「系统设置 → 访问密码安全」中开启保护。\n`,
    );
  } else {
    console.log('');
  }
}

main().catch((err) => {
  console.error('Failed to start Tunesync server:', err);
  process.exit(1);
});
