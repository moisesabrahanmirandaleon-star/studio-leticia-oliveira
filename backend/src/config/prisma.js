import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis;

/**
 * Normaliza DATABASE_URL em ambiente Vercel Serverless:
 * - Remove espaços/aspas acidentais de importações .env
 * - Converte Supabase Session Pooler (:5432) para Transaction Pooler (:6543)
 *   com pgbouncer=true, connection_limit=1 e sslmode=require (recomendado pela Supabase/Prisma para Vercel).
 */
export function resolveRuntimeDatabaseUrl(rawEnvUrl = process.env.DATABASE_URL, isVercel = Boolean(process.env.VERCEL)) {
  if (!rawEnvUrl || typeof rawEnvUrl !== 'string') return undefined;

  let cleaned = rawEnvUrl.trim();
  if (
    (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
    (cleaned.startsWith('"') && cleaned.endsWith('"'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  if (!isVercel || !/^postgres(ql)?:\/\//i.test(cleaned)) {
    return cleaned;
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.hostname.endsWith('.pooler.supabase.com')) {
      if (!parsed.port || parsed.port === '5432') {
        parsed.port = '6543';
      }
      if (!parsed.searchParams.has('pgbouncer')) {
        parsed.searchParams.set('pgbouncer', 'true');
      }
      if (!parsed.searchParams.has('connection_limit')) {
        parsed.searchParams.set('connection_limit', '1');
      }
      if (!parsed.searchParams.has('sslmode')) {
        parsed.searchParams.set('sslmode', 'require');
      }
    }
    return parsed.toString();
  } catch {
    return cleaned;
  }
}

const runtimeDatabaseUrl = resolveRuntimeDatabaseUrl();

const prisma =
  globalForPrisma.__studioPrisma ||
  new PrismaClient({
    ...(runtimeDatabaseUrl ? { datasources: { db: { url: runtimeDatabaseUrl } } } : {}),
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
