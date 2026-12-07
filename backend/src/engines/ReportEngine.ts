import { MappingRule, SimulationResult } from '../types';

export interface MigrationReport {
  title: string;
  generatedAt: string;
  summary: {
    readinessScore: number;
    status: 'ready' | 'caution' | 'blocked';
    totalSourceRows: number;
    validRows: number;
    errorRows: number;
    duplicateRows: number;
  };
  source: {
    id?: string;
    name?: string;
    type?: string;
    rowCount?: number;
    columnCount?: number;
    qualityScore?: number | null;
  };
  destination: {
    id?: string;
    name?: string;
    type?: string;
    columnCount?: number;
  };
  volume: {
    sourceRows: number;
    transformedRows: number;
    errorRows: number;
    duplicateRows: number;
  };
  quality: {
    sourceScore: number | null;
    issues: string[];
  };
  mappings: Array<{
    source: string | null;
    destination: string;
    matchType?: string;
    confidence?: number;
    transformation?: string | null;
  }>;
  transformations: string[];
  errors: SimulationResult['rejectedSamples'];
  warnings: string[];
  recommendations: string[];
  unmappedFields: string[];
}

export class ReportEngine {
  build(input: {
    simulation: SimulationResult;
    rules: MappingRule[];
    source?: {
      id?: string;
      name?: string;
      type?: string;
      rowCount?: number;
      columnCount?: number;
      qualityScore?: number | null;
      profileIssues?: Array<{ message: string; severity?: string }>;
    };
    destination?: {
      id?: string;
      name?: string;
      type?: string;
      columnCount?: number;
    };
    projectName?: string;
  }): MigrationReport {
    const { simulation, rules } = input;
    const score = simulation.readinessScore;

    const status: MigrationReport['summary']['status'] =
      score >= 80 ? 'ready' : score >= 55 ? 'caution' : 'blocked';

    const transformations = [
      ...new Set(
        rules
          .filter((r) => r.transformation?.type)
          .map((r) => {
            const t = r.transformation!;
            const extra =
              t.type === 'split'
                ? ` (${t.params?.index ?? ''})`
                : t.type === 'formatDate'
                ? ` (${t.params?.from} → ${t.params?.to})`
                : '';
            return `${r.destinationColumn}: ${t.type}${extra}`;
          })
      ),
    ];

    const warnings: string[] = [];
    if (simulation.unmappedFields.length) {
      warnings.push(
        `${simulation.unmappedFields.length} champ(s) destination non mappé(s)`
      );
    }
    if (simulation.duplicateRows > 0) {
      warnings.push(`${simulation.duplicateRows} doublon(s) détecté(s)`);
    }
    if (simulation.errorRows > 0) {
      warnings.push(`${simulation.errorRows} ligne(s) en erreur`);
    }

    const qualityIssues =
      input.source?.profileIssues?.map((i) => i.message).slice(0, 15) || [];

    return {
      title: `Rapport de migration${input.projectName ? ` — ${input.projectName}` : ''}`,
      generatedAt: new Date().toISOString(),
      summary: {
        readinessScore: score,
        status,
        totalSourceRows: simulation.totalSourceRows,
        validRows: simulation.validRows,
        errorRows: simulation.errorRows,
        duplicateRows: simulation.duplicateRows,
      },
      source: {
        id: input.source?.id,
        name: input.source?.name,
        type: input.source?.type,
        rowCount: input.source?.rowCount,
        columnCount: input.source?.columnCount,
        qualityScore: input.source?.qualityScore ?? null,
      },
      destination: {
        id: input.destination?.id,
        name: input.destination?.name,
        type: input.destination?.type,
        columnCount: input.destination?.columnCount,
      },
      volume: {
        sourceRows: simulation.totalSourceRows,
        transformedRows: simulation.transformedRows,
        errorRows: simulation.errorRows,
        duplicateRows: simulation.duplicateRows,
      },
      quality: {
        sourceScore: input.source?.qualityScore ?? null,
        issues: qualityIssues,
      },
      mappings: rules.map((r) => ({
        source: r.sourceColumn,
        destination: r.destinationColumn,
        matchType: r.matchType,
        confidence: r.confidence,
        transformation: r.transformation?.type || null,
      })),
      transformations,
      errors: simulation.rejectedSamples,
      warnings,
      recommendations: simulation.recommendations,
      unmappedFields: simulation.unmappedFields,
    };
  }

  /**
   * Simple printable HTML report (can be printed to PDF from the browser).
   */
  toHtml(report: MigrationReport): string {
    const statusLabel =
      report.summary.status === 'ready'
        ? 'Prêt'
        : report.summary.status === 'caution'
        ? 'Attention'
        : 'Bloqué';
    const statusColor =
      report.summary.status === 'ready'
        ? '#16a34a'
        : report.summary.status === 'caution'
        ? '#d97706'
        : '#dc2626';

    const esc = (s: any) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const rows = report.mappings
      .map(
        (m) =>
          `<tr>
            <td>${esc(m.source || '—')}</td>
            <td>${esc(m.destination)}</td>
            <td>${esc(m.matchType || '')}</td>
            <td>${m.confidence ?? ''}%</td>
            <td>${esc(m.transformation || '—')}</td>
          </tr>`
      )
      .join('');

    const errs = report.errors
      .slice(0, 20)
      .map(
        (e) =>
          `<tr>
            <td>${e.row}</td>
            <td>${esc(e.column)}</td>
            <td>${esc(e.value)}</td>
            <td>${esc(e.error)}</td>
            <td>${esc(e.suggestion || '')}</td>
          </tr>`
      )
      .join('');

    return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>${esc(report.title)}</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 40px; color: #0f172a; line-height: 1.45; }
    h1 { font-size: 1.5rem; margin-bottom: 0.25rem; }
    h2 { font-size: 1.1rem; margin-top: 1.75rem; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.35rem; }
    .meta { color: #64748b; font-size: 0.875rem; }
    .score { font-size: 2rem; font-weight: 700; color: ${statusColor}; }
    .badge { display: inline-block; padding: 0.2rem 0.6rem; border-radius: 999px; background: ${statusColor}; color: #fff; font-size: 0.75rem; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 0.85rem; margin-top: 0.5rem; }
    th, td { border: 1px solid #e2e8f0; padding: 0.4rem 0.55rem; text-align: left; }
    th { background: #f8fafc; }
    ul { margin: 0.4rem 0; padding-left: 1.2rem; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.75rem; margin: 1rem 0; }
    .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 0.75rem; }
    .card .label { font-size: 0.7rem; color: #64748b; text-transform: uppercase; }
    .card .value { font-size: 1.25rem; font-weight: 700; }
    @media print { body { margin: 16px; } }
  </style>
</head>
<body>
  <h1>${esc(report.title)}</h1>
  <p class="meta">Généré le ${esc(new Date(report.generatedAt).toLocaleString('fr-CA'))}</p>

  <p>
    <span class="score">${report.summary.readinessScore}/100</span>
    &nbsp; <span class="badge">${statusLabel}</span>
  </p>

  <div class="grid">
    <div class="card"><div class="label">Lignes source</div><div class="value">${report.volume.sourceRows}</div></div>
    <div class="card"><div class="label">Valides</div><div class="value">${report.summary.validRows}</div></div>
    <div class="card"><div class="label">Erreurs</div><div class="value">${report.summary.errorRows}</div></div>
    <div class="card"><div class="label">Doublons</div><div class="value">${report.summary.duplicateRows}</div></div>
  </div>

  <h2>Source & destination</h2>
  <p><strong>Source :</strong> ${esc(report.source.name || '—')}
    (${esc(report.source.type || '')}, ${report.source.rowCount ?? '—'} lignes,
    qualité ${report.source.qualityScore ?? '—'}/100)</p>
  <p><strong>Destination :</strong> ${esc(report.destination.name || '—')}
    (${esc(report.destination.type || '')})</p>

  <h2>Recommandations</h2>
  <ul>${report.recommendations.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>

  ${
    report.warnings.length
      ? `<h2>Avertissements</h2><ul>${report.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`
      : ''
  }

  ${
    report.unmappedFields.length
      ? `<h2>Champs non mappés</h2><p>${esc(report.unmappedFields.join(', '))}</p>`
      : ''
  }

  <h2>Mappings</h2>
  <table>
    <thead><tr><th>Source</th><th>Destination</th><th>Type</th><th>Confiance</th><th>Transform</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  ${
    report.transformations.length
      ? `<h2>Transformations appliquées</h2><ul>${report.transformations.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
      : ''
  }

  ${
    errs
      ? `<h2>Échantillon d'erreurs</h2>
  <table>
    <thead><tr><th>Ligne</th><th>Colonne</th><th>Valeur</th><th>Erreur</th><th>Suggestion</th></tr></thead>
    <tbody>${errs}</tbody>
  </table>`
      : ''
  }

  <p class="meta" style="margin-top:2rem">DataBridge AI — Rapport de migration</p>
</body>
</html>`;
  }
}

export const reportEngine = new ReportEngine();
