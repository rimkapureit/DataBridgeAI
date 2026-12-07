import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import fs from 'fs';
import { config } from './config';
import authRoutes from './routes/auth';
import projectRoutes from './routes/projects';
import dataSourceRoutes from './routes/datasources';
import mappingRoutes from './routes/mappings';
import dashboardRoutes from './routes/dashboard';

const app = express();

// Security
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: config.corsOrigin,
    credentials: true,
  })
);
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 500,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Ensure directories
[config.uploadDir].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// Routes
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'DataBridge AI',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/datasources', dataSourceRoutes);
app.use('/api/mappings', mappingRoutes);
app.use('/api/dashboard', dashboardRoutes);

// Error handler
app.use(
  (
    err: any,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error(err);
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(err.status || 500).json({
      error: err.message || 'Internal server error',
    });
  }
);

app.listen(config.port, () => {
  console.log(`
╔══════════════════════════════════════════╗
║         DataBridge AI Backend            ║
║  Intelligent Data Migration Platform     ║
╠══════════════════════════════════════════╣
║  Port: ${config.port}                              ║
║  Env:  ${config.env.padEnd(32)}║
║  API:  http://localhost:${config.port}/api          ║
╚══════════════════════════════════════════╝
  `);
});

export default app;
