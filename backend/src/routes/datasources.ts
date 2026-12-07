import { Router, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../utils/prisma';
import { config } from '../config';
import { AuthRequest, authenticate } from '../middleware/auth';
import { fileConnector } from '../connectors/FileConnector';
import { dataProfiler } from '../engines/DataProfiler';
import { mappingEngine } from '../engines/MappingEngine';
import { transformationEngine } from '../engines/TransformationEngine';
import { simulationEngine } from '../engines/SimulationEngine';
import { reportEngine } from '../engines/ReportEngine';

const router = Router();
router.use(authenticate);

// Ensure upload dir
if (!fs.existsSync(config.uploadDir)) {
  fs.mkdirSync(config.uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => {
    const unique = `${Date.now()}-${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: config.maxFileSizeMb * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      '.csv',
      '.xlsx',
      '.xls',
      '.json',
      '.txt',
      '.xml',
    ];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error(`File type ${ext} not allowed`));
  },
});

/**
 * Upload + auto-profile a data source
 */
router.post(
  '/upload',
  upload.single('file'),
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded' });
        return;
      }

      const { projectId, role = 'source', name } = req.body;
      const filePath = req.file.path;
      const originalName = req.file.originalname;
      const ext = path.extname(originalName).toLowerCase().replace('.', '');

      // Parse
      const parsed = await fileConnector.parse(filePath);

      // Profile
      const profile = dataProfiler.profile(parsed.rows, parsed.columns);

      const ds = await prisma.dataSource.create({
        data: {
          name: name || originalName,
          type: ext === 'xls' ? 'xlsx' : ext,
          role: role === 'destination' ? 'destination' : 'source',
          filePath,
          originalName,
          mimeType: req.file.mimetype,
          rowCount: parsed.rowCount,
          columnCount: parsed.columns.length,
          schemaJson: JSON.stringify(
            profile.columns.map((c) => ({
              name: c.name,
              technicalType: c.technicalType,
              semanticType: c.semanticType,
              confidence: c.confidence,
              format: c.format,
            }))
          ),
          profileJson: JSON.stringify(profile),
          qualityScore: profile.overallQualityScore,
          projectId: projectId || null,
          tenantId: req.user!.tenantId,
        },
      });

      // Update project status if linked
      if (projectId) {
        await prisma.project.updateMany({
          where: { id: projectId, tenantId: req.user!.tenantId },
          data: { status: 'analysis' },
        });
      }

      res.status(201).json({
        dataSource: {
          id: ds.id,
          name: ds.name,
          type: ds.type,
          role: ds.role,
          rowCount: ds.rowCount,
          columnCount: ds.columnCount,
          qualityScore: ds.qualityScore,
          originalName: ds.originalName,
          createdAt: ds.createdAt,
        },
        profile,
      });
    } catch (err: any) {
      console.error(err);
      // Cleanup file on error
      if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      res.status(500).json({ error: err.message || 'Upload failed' });
    }
  }
);

router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const { projectId, role } = req.query;
    const sources = await prisma.dataSource.findMany({
      where: {
        tenantId: req.user!.tenantId,
        ...(projectId ? { projectId: String(projectId) } : {}),
        ...(role ? { role: String(role) } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        type: true,
        role: true,
        rowCount: true,
        columnCount: true,
        qualityScore: true,
        originalName: true,
        projectId: true,
        createdAt: true,
      },
    });
    res.json(sources);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to list data sources' });
  }
});

router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const ds = await prisma.dataSource.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId },
    });
    if (!ds) {
      res.status(404).json({ error: 'Data source not found' });
      return;
    }

    const profile = ds.profileJson ? JSON.parse(ds.profileJson) : null;
    const schema = ds.schemaJson ? JSON.parse(ds.schemaJson) : null;

    res.json({
      ...ds,
      profile,
      schema,
      profileJson: undefined,
      schemaJson: undefined,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch data source' });
  }
});

router.get('/:id/profile', async (req: AuthRequest, res: Response) => {
  try {
    const ds = await prisma.dataSource.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId },
    });
    if (!ds || !ds.profileJson) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    res.json(JSON.parse(ds.profileJson));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

/**
 * Compare two data sources and generate mapping suggestions
 */
router.post('/compare', async (req: AuthRequest, res: Response) => {
  try {
    const { sourceId, destinationId, projectId } = req.body;
    if (!sourceId || !destinationId) {
      res.status(400).json({ error: 'sourceId and destinationId required' });
      return;
    }

    const [source, dest] = await Promise.all([
      prisma.dataSource.findFirst({
        where: { id: sourceId, tenantId: req.user!.tenantId },
      }),
      prisma.dataSource.findFirst({
        where: { id: destinationId, tenantId: req.user!.tenantId },
      }),
    ]);

    if (!source || !dest) {
      res.status(404).json({ error: 'Source or destination not found' });
      return;
    }

    const sourceProfile = source.profileJson
      ? JSON.parse(source.profileJson)
      : null;
    const destProfile = dest.profileJson ? JSON.parse(dest.profileJson) : null;

    if (!sourceProfile || !destProfile) {
      res.status(400).json({ error: 'Both sources must be profiled first' });
      return;
    }

    const comparison = mappingEngine.generateMappings(
      sourceProfile.columns,
      destProfile.columns
    );

    // Also suggest calculated fields
    const calculated = mappingEngine.suggestCalculated(
      sourceProfile.columns,
      destProfile.columns
    );

    // Merge calculated into suggested (prefer calculated for FullName etc.)
    for (const calc of calculated) {
      const idx = comparison.suggestedMappings.findIndex(
        (m) => m.destinationColumn === calc.destinationColumn
      );
      if (idx >= 0) {
        comparison.suggestedMappings[idx] = calc;
      } else {
        comparison.suggestedMappings.push(calc);
      }
    }

    // Persist mapping draft if project given
    let mappingId: string | null = null;
    if (projectId) {
      const mapping = await prisma.mapping.create({
        data: {
          name: `${source.name} → ${dest.name}`,
          sourceId,
          destinationId,
          projectId,
          rulesJson: JSON.stringify(comparison.suggestedMappings),
          confidenceAvg:
            comparison.suggestedMappings.reduce((s, m) => s + m.confidence, 0) /
            Math.max(comparison.suggestedMappings.length, 1),
          status: 'draft',
        },
      });
      mappingId = mapping.id;

      await prisma.project.updateMany({
        where: { id: projectId, tenantId: req.user!.tenantId },
        data: { status: 'mapping' },
      });
    }

    res.json({
      comparison,
      mappingId,
      source: { id: source.id, name: source.name, qualityScore: source.qualityScore },
      destination: { id: dest.id, name: dest.name, qualityScore: dest.qualityScore },
    });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Comparison failed' });
  }
});


/**
 * Full migration simulation (dry-run) — no file written
 */
router.post('/simulate', async (req: AuthRequest, res: Response) => {
  try {
    const { sourceId, destinationId, rules } = req.body;
    if (!sourceId || !rules) {
      res.status(400).json({ error: 'sourceId and rules required' });
      return;
    }

    const source = await prisma.dataSource.findFirst({
      where: { id: sourceId, tenantId: req.user!.tenantId },
    });
    if (!source || !source.filePath) {
      res.status(404).json({ error: 'Source not found' });
      return;
    }

    let destProfile: any = null;
    let destination = null;
    if (destinationId) {
      destination = await prisma.dataSource.findFirst({
        where: { id: destinationId, tenantId: req.user!.tenantId },
      });
      if (destination?.profileJson) {
        destProfile = JSON.parse(destination.profileJson);
      }
    }

    const sourceProfile = source.profileJson ? JSON.parse(source.profileJson) : null;
    const parsed = await fileConnector.parse(source.filePath);

    const simulation = simulationEngine.simulate(parsed.rows, rules, {
      sourceColumns: sourceProfile?.columns?.map((c: any) => c.name) || parsed.columns,
      destinationColumns: destProfile?.columns?.map((c: any) => c.name),
      sourceQualityScore: source.qualityScore,
    });

    res.json({
      simulation,
      source: {
        id: source.id,
        name: source.name,
        qualityScore: source.qualityScore,
        rowCount: source.rowCount,
      },
      destination: destination
        ? { id: destination.id, name: destination.name, qualityScore: destination.qualityScore }
        : null,
    });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Simulation failed' });
  }
});

/**
 * Build migration report (JSON + optional HTML)
 */
router.post('/report', async (req: AuthRequest, res: Response) => {
  try {
    const { sourceId, destinationId, mappingId, projectId, rules, format = 'json' } = req.body;
    if (!sourceId || !rules) {
      res.status(400).json({ error: 'sourceId and rules required' });
      return;
    }

    const source = await prisma.dataSource.findFirst({
      where: { id: sourceId, tenantId: req.user!.tenantId },
    });
    if (!source || !source.filePath) {
      res.status(404).json({ error: 'Source not found' });
      return;
    }

    const destination = destinationId
      ? await prisma.dataSource.findFirst({
          where: { id: destinationId, tenantId: req.user!.tenantId },
        })
      : null;

    const project = projectId
      ? await prisma.project.findFirst({
          where: { id: projectId, tenantId: req.user!.tenantId },
        })
      : null;

    const sourceProfile = source.profileJson ? JSON.parse(source.profileJson) : null;
    const destProfile = destination?.profileJson ? JSON.parse(destination.profileJson) : null;
    const parsed = await fileConnector.parse(source.filePath);

    const simulation = simulationEngine.simulate(parsed.rows, rules, {
      sourceColumns: sourceProfile?.columns?.map((c: any) => c.name) || parsed.columns,
      destinationColumns: destProfile?.columns?.map((c: any) => c.name),
      sourceQualityScore: source.qualityScore,
    });

    const report = reportEngine.build({
      simulation,
      rules,
      source: {
        id: source.id,
        name: source.name,
        type: source.type,
        rowCount: source.rowCount ?? parsed.rowCount,
        columnCount: source.columnCount ?? undefined,
        qualityScore: source.qualityScore,
        profileIssues: sourceProfile?.issues,
      },
      destination: destination
        ? {
            id: destination.id,
            name: destination.name,
            type: destination.type,
            columnCount: destination.columnCount ?? undefined,
          }
        : undefined,
      projectName: project?.name,
    });

    // Persist report if project linked
    if (projectId) {
      await prisma.report.create({
        data: {
          title: report.title,
          type: 'migration',
          contentJson: JSON.stringify(report),
          projectId,
        },
      });
    }

    if (format === 'html') {
      const html = reportEngine.toHtml(report);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="migration-report-${Date.now()}.html"`
      );
      res.send(html);
      return;
    }

    res.json({ report, simulation });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Report failed' });
  }
});

/**
 * Preview transformation
 */
router.post('/preview', async (req: AuthRequest, res: Response) => {
  try {
    const { sourceId, rules, limit = 20 } = req.body;
    if (!sourceId || !rules) {
      res.status(400).json({ error: 'sourceId and rules required' });
      return;
    }

    const ds = await prisma.dataSource.findFirst({
      where: { id: sourceId, tenantId: req.user!.tenantId },
    });
    if (!ds || !ds.filePath) {
      res.status(404).json({ error: 'Source not found' });
      return;
    }

    const parsed = await fileConnector.parse(ds.filePath, {
      maxRows: Math.min(limit * 2, 200),
    });
    const preview = transformationEngine.preview(parsed.rows, rules, limit);

    res.json(preview);
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Preview failed' });
  }
});

/**
 * Execute transformation + export
 */
router.post('/transform', async (req: AuthRequest, res: Response) => {
  try {
    const {
      sourceId,
      destinationId,
      mappingId,
      projectId,
      rules,
      format = 'csv',
    } = req.body;

    if (!sourceId || !rules) {
      res.status(400).json({ error: 'sourceId and rules required' });
      return;
    }

    const ds = await prisma.dataSource.findFirst({
      where: { id: sourceId, tenantId: req.user!.tenantId },
    });
    if (!ds || !ds.filePath) {
      res.status(404).json({ error: 'Source not found' });
      return;
    }

    // Create job
    let jobId: string | null = null;
    if (projectId && mappingId) {
      const job = await prisma.migrationJob.create({
        data: {
          status: 'running',
          progress: 0,
          mappingId,
          projectId,
          startedAt: new Date(),
        },
      });
      jobId = job.id;
      await prisma.project.update({
        where: { id: projectId },
        data: { status: 'running' },
      });
    }

    const parsed = await fileConnector.parse(ds.filePath);

    // Gate export on readiness score unless forceExport=true
    const READINESS_EXPORT_MIN = 55;
    const forceExport = !!req.body.forceExport;
    if (!forceExport) {
      let destProfile: any = null;
      if (destinationId) {
        const dest = await prisma.dataSource.findFirst({
          where: { id: destinationId, tenantId: req.user!.tenantId },
        });
        if (dest?.profileJson) destProfile = JSON.parse(dest.profileJson);
      }
      const sourceProfile = ds.profileJson ? JSON.parse(ds.profileJson) : null;
      const simulation = simulationEngine.simulate(parsed.rows, rules, {
        sourceColumns: sourceProfile?.columns?.map((c: any) => c.name) || parsed.columns,
        destinationColumns: destProfile?.columns?.map((c: any) => c.name),
        sourceQualityScore: ds.qualityScore,
      });
      if (simulation.readinessScore < READINESS_EXPORT_MIN) {
        res.status(409).json({
          error: `Export bloqué : score de préparation ${simulation.readinessScore}/100 (minimum ${READINESS_EXPORT_MIN})`,
          code: 'READINESS_TOO_LOW',
          simulation,
          minScore: READINESS_EXPORT_MIN,
        });
        return;
      }
    }

    const { result, errors, stats } = transformationEngine.transform(
      parsed.rows,
      rules
    );

    // Export — only allow known formats
    const allowedFormats = ['csv', 'xlsx', 'json'] as const;
    const exportFormat = allowedFormats.includes(format as any)
      ? (format as 'csv' | 'xlsx' | 'json')
      : 'csv';
    const outName = `export-${Date.now()}.${exportFormat}`;
    const outPath = path.join(config.uploadDir, outName);
    await fileConnector.export(result, outPath, exportFormat);

    // Update job
    if (jobId) {
      await prisma.migrationJob.update({
        where: { id: jobId },
        data: {
          status: errors.length > 0 && stats.success === 0 ? 'failed' : 'completed',
          progress: 100,
          totalRows: stats.total,
          validRows: stats.success,
          errorRows: stats.errors,
          errorLogJson: JSON.stringify(errors.slice(0, 100)),
          statsJson: JSON.stringify(stats),
          resultPath: outPath,
          completedAt: new Date(),
        },
      });
      if (projectId) {
        await prisma.project.update({
          where: { id: projectId },
          data: {
            status:
              errors.length > 0 && stats.success === 0 ? 'failed' : 'completed',
          },
        });
      }
    }

    res.json({
      jobId,
      stats,
      errors: errors.slice(0, 50),
      downloadUrl: `/api/datasources/download/${outName}`,
      filename: outName,
      format: exportFormat,
      sample: result.slice(0, 10),
    });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Transformation failed' });
  }
});

router.get('/download/:filename', authenticate, (req: AuthRequest, res: Response) => {
  const safeName = path.basename(req.params.filename);
  const filePath = path.join(config.uploadDir, safeName);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  const ext = path.extname(safeName).toLowerCase();
  const contentTypes: Record<string, string> = {
    '.csv': 'text/csv; charset=utf-8',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.json': 'application/json; charset=utf-8',
  };
  const contentType = contentTypes[ext] || 'application/octet-stream';
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  res.download(filePath, safeName);
});

/**
 * Update data source metadata (name, role)
 * Useful when user selected wrong role at upload time
 */
router.patch('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const ds = await prisma.dataSource.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId },
    });
    if (!ds) {
      res.status(404).json({ error: 'Data source not found' });
      return;
    }

    const { name, role } = req.body as { name?: string; role?: string };
    const data: { name?: string; role?: string } = {};

    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (!trimmed) {
        res.status(400).json({ error: 'Name cannot be empty' });
        return;
      }
      data.name = trimmed;
    }

    if (role !== undefined) {
      if (role !== 'source' && role !== 'destination') {
        res.status(400).json({ error: 'Role must be "source" or "destination"' });
        return;
      }
      data.role = role;
    }

    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: 'Nothing to update' });
      return;
    }

    const updated = await prisma.dataSource.update({
      where: { id: ds.id },
      data,
      select: {
        id: true,
        name: true,
        type: true,
        role: true,
        rowCount: true,
        columnCount: true,
        qualityScore: true,
        originalName: true,
        projectId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update data source' });
  }
});

router.delete('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const ds = await prisma.dataSource.findFirst({
      where: { id: req.params.id, tenantId: req.user!.tenantId },
    });
    if (!ds) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    if (ds.filePath && fs.existsSync(ds.filePath)) {
      fs.unlinkSync(ds.filePath);
    }
    await prisma.dataSource.delete({ where: { id: ds.id } });
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Delete failed' });
  }
});

export default router;
