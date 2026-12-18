import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis;

const prisma =
  globalForPrisma.__studioPrisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']
  });

// Reutiliza o singleton também em ambientes serverless (Vercel) para não esgotar o pool do Supabase
globalForPrisma.__studioPrisma = prisma;

/**
 * Identifica erros transitórios de conexão ou configuração do banco de dados (ex: Supabase pausado,
 * reconexão de pooler, timeout temporário ou DATABASE_URL ausente) para retornar 503 em vez de 403/500.
 */
export function isDatabaseConnectionError(error) {
  if (!error) return false;
  const code = error.code || '';
  const name = error.name || '';
  const msg = String(error.message || '').toLowerCase();

  return (
    name === 'PrismaClientInitializationError' ||
    name === 'PrismaClientRustPanicError' ||
    ['P1001', 'P1002', 'P1008', 'P1012', 'P1017', 'P2024'].includes(code) ||
    msg.includes('environment variable not found: database_url') ||
    msg.includes("can't reach database") ||
    msg.includes('connection timed out') ||
    msg.includes('connection terminated') ||
    msg.includes('server has closed the connection') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound')
  );
}

export default prisma;
