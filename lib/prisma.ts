import { PrismaClient } from '@prisma/client';

// Evita múltiplas instâncias do Prisma Client no modo de desenvolvimento do Next.js
const globalForPrisma = global as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    // Defina PRISMA_LOG_QUERIES=true no .env para ver o SQL no terminal
    log: process.env.PRISMA_LOG_QUERIES === 'true' ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
