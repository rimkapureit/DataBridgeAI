import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import { AuthRequest, authenticate } from '../middleware/auth';

const router = Router();
router.use(authenticate);

const createSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().optional(),
});

router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const projects = await prisma.project.findMany({
      where: { tenantId: req.user!.tenantId },
      orderBy: { updatedAt: 'desc' },
      include: {
        owner: { select: { firstName: true, lastName: true, email: true } },
        _count: { select: { dataSources: true, mappings: true, jobs: true } },
      },
    });
    res.json(projects);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to list projects' });
  }
});

router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId },
      include: {
        dataSources: true,
        mappings: { include: { source: true, destination: true } },
        jobs: { orderBy: { createdAt: 'desc' }, take: 10 },
        reports: { orderBy: { createdAt: 'desc' }, take: 5 },
        owner: { select: { firstName: true, lastName: true, email: true } },
      },
    });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    res.json(project);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch project' });
  }
});

router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const body = createSchema.parse(req.body);
    const project = await prisma.project.create({
      data: {
        name: body.name,
        description: body.description,
        status: 'draft',
        tenantId: req.user!.tenantId,
        ownerId: req.user!.id,
      },
    });
    res.status(201).json(project);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      res.status(400).json({ error: 'Validation failed', details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Failed to create project' });
  }
});

router.patch('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const existing = await prisma.project.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId },
    });
    if (!existing) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const { name, description, status } = req.body;
    const project = await prisma.project.update({
      where: { id: req.params.id },
      data: {
        ...(name && { name }),
        ...(description !== undefined && { description }),
        ...(status && { status }),
      },
    });
    res.json(project);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update project' });
  }
});

router.delete('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const existing = await prisma.project.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId },
    });
    if (!existing) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    await prisma.project.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete project' });
  }
});

export default router;
