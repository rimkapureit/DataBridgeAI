import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding DataBridge AI demo data...');

  const passwordHash = await bcrypt.hash('Demo1234!', 12);

  const tenant = await prisma.tenant.upsert({
    where: { slug: 'demo-corp' },
    update: {},
    create: {
      name: 'Demo Corporation',
      slug: 'demo-corp',
      plan: 'pro',
    },
  });

  const user = await prisma.user.upsert({
    where: { email: 'demo@databridge.ai' },
    update: {},
    create: {
      email: 'demo@databridge.ai',
      passwordHash,
      firstName: 'Alex',
      lastName: 'Martin',
      role: 'admin',
      tenantId: tenant.id,
    },
  });

  console.log('Demo tenant & user created');
  console.log('  Email: demo@databridge.ai');
  console.log('  Password: Demo1234!');
  console.log('  Tenant:', tenant.name);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
