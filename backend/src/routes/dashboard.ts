import { Router, Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest, authenticate } from '../middleware/auth';

const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;

    const [
      projectCount,
      activeProjects,
      completedMigrations,
      dataSourceCount,
      mappingCount,
      recentProjects,
      avgQuality,
      recentJobs,
    ] = await Promise.all([
      prisma.project.count({ where: { tenantId } }),
      prisma.project.count({
        where: {
          tenantId,
          status: { in: ['analysis', 'mapping', 'validation', 'ready', 'running'] },
        },
      }),
      prisma.project.count({ where: { tenantId, status: 'completed' } }),
      prisma.dataSource.count({ where: { tenantId } }),
      prisma.mapping.count({ where: { project: { tenantId } } }),
      prisma.project.findMany({
        where: { tenantId },
        orderBy: { updatedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          name: true,
          status: true,
          updatedAt: true,
          _count: { select: { dataSources: true, mappings: true } },
        },
      }),
      prisma.dataSource.aggregate({
        where: { tenantId, qualityScore: { not: null } },
        _avg: { qualityScore: true },
      }),
      prisma.migrationJob.findMany({
        where: { project: { tenantId } },
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: {
          project: { select: { name: true } },
          mapping: { select: { name: true } },
        },
      }),
    ]);

    res.json({
      stats: {
        projects: projectCount,
        activeProjects,
        completedMigrations,
        dataSources: dataSourceCount,
        mappings: mappingCount,
        averageQuality: Math.round(avgQuality._avg.qualityScore || 0),
      },
      recentProjects,
      recentJobs,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load dashboard' });
  }
});

export default router;
