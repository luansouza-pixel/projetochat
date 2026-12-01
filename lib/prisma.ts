import { PrismaClient } from '@prisma/client';

// Evita múltiplas instâncias do Prisma Client no modo de desenvolvimento do Next.js
const globalForPrisma = global as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: ['query'], // Opcional: mostra as consultas SQL no terminal para ajudar a debugar
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;