import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';

import prisma, { isDatabaseConnectionError } from './config/prisma.js';
import authRoutes from './routes/authRoutes.js';
import serviceRoutes from './routes/serviceRoutes.js';
import stylistRoutes from './routes/stylistRoutes.js';
import scheduleRoutes from './routes/scheduleRoutes.js';
import appointmentRoutes from './routes/appointmentRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import bonusRoutes from './routes/bonusRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isVercel = Boolean(process.env.VERCEL);
const distPath = path.resolve(__dirname, '../../frontend/dist');
const uploadsPath = isVercel
  ? path.join(os.tmpdir(), 'studio-uploads')
  : path.resolve(__dirname, '../uploads');

// Garantir que a pasta de uploads exista sem quebrar em filesystems read-only (Vercel Serverless)
try {
  if (!fs.existsSync(uploadsPath)) {
    fs.mkdirSync(uploadsPath, { recursive: true });
  }
} catch (err) {
  console.warn('[Server] Pasta de uploads indisponível em disco (modo serverless):', err.message);
}

const app = express();

// Middlewares
const corsOptions = {
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Servir arquivos de upload estáticos (fotos de clientes, procedimentos, banners)
app.use('/uploads', express.static(uploadsPath));

// Servir catálogo de fotos de procedimentos também pelo backend caso solicitado
const catalogoPath = path.resolve(__dirname, '../../frontend/public/catalogo');
if (fs.existsSync(catalogoPath)) {
  app.use('/catalogo', express.static(catalogoPath));
}

// Rota de Health Check (rápida por padrão para Render/monitors; ?db=true testa e mantém o banco ativo)
app.get('/api/health', async (req, res) => {
  const checkDb = req.query.db === 'true' || req.query.db === '1';
  const payload = {
    status: 'ok',
    service: 'Studio de Beleza API',
    runtime: isVercel ? 'vercel-serverless' : 'node-server',
    dbConfigured: Boolean(process.env.DATABASE_URL),
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  };

  if (!checkDb) {
    return res.json(payload);
  }

  if (!process.env.DATABASE_URL) {
    return res.status(503).json({
      ...payload,
      status: 'degraded',
      database: 'not_configured',
      error: 'DATABASE_URL não configurada nas variáveis de ambiente do servidor.'
    });
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.json({ ...payload, database: 'connected' });
  } catch (err) {
    console.error('Health check DB falhou:', err);
    // Mensagem sanitizada sem vazar credenciais/URLs para diagnóstico rápido
    const safeMsg = String(err?.message || '')
      .replace(/postgres(ql)?:\/\/[^\s"'`]+/gi, 'postgresql://***')
      .slice(0, 350);
    return res.status(503).json({
      ...payload,
      status: 'degraded',
      database: 'unreachable',
      errorCode: err?.code || null,
      errorName: err?.name || null,
      diagnostic: safeMsg,
      error: 'Banco de dados temporariamente indisponível.'
    });
  }
});

// Registro de rotas da API
app.use('/api/auth', authRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/stylists', stylistRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/bonus', bonusRoutes);
app.use('/api/notifications', notificationRoutes);

// Servir frontend compilado em produção caso a pasta dist exista
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.resolve(distPath, 'index.html'));
  });
} else {
  // Em deploys backend-only (ex: Render), responder 200 OK na raiz para monitors de uptime
  app.get('/', (req, res) => {
    res.json({
      status: 'ok',
      service: 'Studio Letícia Oliveira API',
      health: '/api/health',
      timestamp: new Date().toISOString()
    });
  });
}

// Tratamento de rotas de API inexistentes (404)
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint da API não encontrado.' });
});

// Tratamento de rotas gerais inexistentes (404 caso não haja dist)
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint não encontrado.' });
});

// Middleware global de erro
app.use((err, req, res, next) => {
  console.error('Unhandled Server Error:', err);
  if (isDatabaseConnectionError(err)) {
    return res.status(503).json({
      error: 'Banco de dados temporariamente indisponível. Tente novamente em instantes.'
    });
  }
  res.status(500).json({
    error: 'Ocorreu um erro interno no servidor.',
    details: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

export default app;
