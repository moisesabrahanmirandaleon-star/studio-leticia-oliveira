import app from './app.js';
import prisma from './config/prisma.js';

const PORT = Number(process.env.PORT) || 5000;
const HOST = '0.0.0.0';

const server = app.listen(PORT, HOST, () => {
  console.log(`\n======================================================`);
  console.log(`🌸 Studio de Beleza API rodando em http://${HOST}:${PORT}`);
  console.log(`📡 Health Check: http://localhost:${PORT}/api/health`);
  console.log(`======================================================\n`);
});

// Evita 502 Bad Gateway intermitentes atrás de proxies como Cloudflare/Render (idle timeout ~60s)
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

async function shutdown(signal) {
  console.log(`\n[Server] Sinal ${signal} recebido. Encerrando graciosamente...`);
  server.close(async () => {
    try {
      await prisma.$disconnect();
    } catch (err) {
      console.error('[Server] Erro ao desconectar Prisma:', err.message);
    }
    process.exit(0);
  });

  setTimeout(() => {
    console.error('[Server] Forçando encerramento após timeout.');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Server] Uncaught Exception:', err);
});
