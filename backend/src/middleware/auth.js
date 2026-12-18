import jwt from 'jsonwebtoken';
import prisma, { isDatabaseConnectionError } from '../config/prisma.js';

const JWT_SECRET = process.env.JWT_SECRET || 'studio_beleza_super_secret_jwt_key_2026';

export async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Token de autenticação não fornecido.' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Token inválido ou expirado.' });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: { stylist: true }
    });

    if (!user) {
      return res.status(401).json({ error: 'Usuário não encontrado.' });
    }

    req.user = user;
    next();
  } catch (error) {
    console.error('Erro ao validar usuário no banco de dados:', error);
    if (isDatabaseConnectionError(error)) {
      return res.status(503).json({
        error: 'Banco de dados temporariamente indisponível. Tente novamente em instantes.'
      });
    }
    return res.status(500).json({ error: 'Erro interno ao validar sessão.' });
  }
}

export function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'ADMIN') {
    return next();
  }
  return res.status(403).json({ error: 'Acesso restrito a administradores.' });
}
