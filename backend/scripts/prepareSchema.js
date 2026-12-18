import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');
const envPath = path.resolve(backendRoot, '.env');
const schemaPath = path.resolve(backendRoot, 'prisma', 'schema.prisma');

// Carrega .env caso exista localmente (sem sobrescrever variáveis já fornecidas pelo ambiente da nuvem)
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

const rawUrl = (process.env.DATABASE_URL || '').trim();
const isVercel = Boolean(process.env.VERCEL);
const isPostgres = rawUrl.startsWith('postgres://') || rawUrl.startsWith('postgresql://');
const targetProvider = isPostgres || isVercel ? 'postgresql' : 'sqlite';

if (fs.existsSync(schemaPath)) {
  let schemaContent = fs.readFileSync(schemaPath, 'utf-8');
  let modified = false;

  // Em ambientes Vercel Serverless, garantir binaryTargets para RHEL OpenSSL 3.0.x
  const targetGenerator = isVercel
    ? `generator client {
  provider      = "prisma-client-js"
  binaryTargets = ["native", "rhel-openssl-3.0.x"]
}`
    : `generator client {
  provider = "prisma-client-js"
}`;

  const generatorRegex = /generator client \{[\s\S]*?\}/;
  if (generatorRegex.test(schemaContent)) {
    const currentGen = schemaContent.match(generatorRegex)[0];
    if (currentGen !== targetGenerator) {
      schemaContent = schemaContent.replace(generatorRegex, targetGenerator);
      modified = true;
    }
  }

  if (targetProvider === 'sqlite') {
    const sqliteDatasource = `datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}`;
    const datasourceRegex = /datasource db \{[\s\S]*?\}/;
    if (datasourceRegex.test(schemaContent)) {
      const currentMatch = schemaContent.match(datasourceRegex)[0];
      if (currentMatch !== sqliteDatasource) {
        schemaContent = schemaContent.replace(datasourceRegex, sqliteDatasource);
        modified = true;
      }
    }
  } else {
    // Garantir provider = "postgresql" e directUrl (apenas se DIRECT_URL existir)
    const hasDirectUrl = Boolean(process.env.DIRECT_URL && process.env.DIRECT_URL.trim());
    const postgresDatasource = hasDirectUrl
      ? `datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}`
      : `datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}`;
    const datasourceRegex = /datasource db \{[\s\S]*?\}/;
    if (datasourceRegex.test(schemaContent)) {
      const currentMatch = schemaContent.match(datasourceRegex)[0];
      if (currentMatch !== postgresDatasource) {
        schemaContent = schemaContent.replace(datasourceRegex, postgresDatasource);
        modified = true;
      }
    }
  }

  if (modified) {
    fs.writeFileSync(schemaPath, schemaContent, 'utf-8');
    console.log(`[prepareSchema] Prisma schema configurado para provider: ${targetProvider}${isVercel ? ' (Vercel Serverless)' : ''}`);
  }
}
