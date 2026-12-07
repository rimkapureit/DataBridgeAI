import { Router, Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest, authenticate } from '../middleware/auth';

const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const { projectId } = req.query;
    const mappings = await prisma.mapping.findMany({
      where: {
        project: { tenantId: req.user!.tenantId },
        ...(projectId ? { projectId: String(projectId) } : {}),
      },
      include: {
        source: { select: { id: true, name: true, type: true } },
        destination: { select: { id: true, name: true, type: true } },
        project: { select: { id: true, name: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
    res.json(
      mappings.map((m) => ({
        ...m,
        rules: JSON.parse(m.rulesJson),
        transformations: m.transformationsJson
          ? JSON.parse(m.transformationsJson)
          : null,
        rulesJson: undefined,
        transformationsJson: undefined,
      }))
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to list mappings' });
  }
});

router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const mapping = await prisma.mapping.findFirst({
      where: {
        id: req.params.id,
        project: { tenantId: req.user!.tenantId },
      },
      include: {
        source: true,
        destination: true,
        project: true,
        jobs: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
    if (!mapping) {
      res.status(404).json({ error: 'Mapping not found' });
      return;
    }
    res.json({
      ...mapping,
      rules: JSON.parse(mapping.rulesJson),
      transformations: mapping.transformationsJson
        ? JSON.parse(mapping.transformationsJson)
        : null,
      rulesJson: undefined,
      transformationsJson: undefined,
      source: {
        ...mapping.source,
        profile: mapping.source.profileJson
          ? JSON.parse(mapping.source.profileJson)
          : null,
        profileJson: undefined,
        schemaJson: undefined,
      },
      destination: {
        ...mapping.destination,
        profile: mapping.destination.profileJson
          ? JSON.parse(mapping.destination.profileJson)
          : null,
        profileJson: undefined,
        schemaJson: undefined,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch mapping' });
  }
});

router.put('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const existing = await prisma.mapping.findFirst({
      where: {
        id: req.params.id,
        project: { tenantId: req.user!.tenantId },
      },
    });
    if (!existing) {
      res.status(404).json({ error: 'Mapping not found' });
      return;
    }

    const { rules, name, status, transformations } = req.body;
    const confidenceAvg = rules
      ? rules.reduce((s: number, r: any) => s + (r.confidence || 0), 0) /
        Math.max(rules.length, 1)
      : existing.confidenceAvg;

    const updated = await prisma.mapping.update({
      where: { id: req.params.id },
      data: {
        ...(name && { name }),
        ...(status && { status }),
        ...(rules && { rulesJson: JSON.stringify(rules), version: { increment: 1 } }),
        ...(transformations && {
          transformationsJson: JSON.stringify(transformations),
        }),
        confidenceAvg,
      },
    });

    res.json({
      ...updated,
      rules: JSON.parse(updated.rulesJson),
      rulesJson: undefined,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update mapping' });
  }
});

router.delete('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const existing = await prisma.mapping.findFirst({
      where: {
        id: req.params.id,
        project: { tenantId: req.user!.tenantId },
      },
    });
    if (!existing) {
      res.status(404).json({ error: 'Mapping not found' });
      return;
    }
    await prisma.migrationJob.deleteMany({ where: { mappingId: existing.id } });
    await prisma.mapping.delete({ where: { id: existing.id } });
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete mapping' });
  }
});

export default router;

