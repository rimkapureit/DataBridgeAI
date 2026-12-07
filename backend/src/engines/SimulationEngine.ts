import { MappingRule, SimulationResult } from '../types';
import { transformationEngine } from './TransformationEngine';

export class SimulationEngine {
  /**
   * Full dry-run of a migration: transform all rows, collect stats,
   * readiness score and recommendations — without writing an export file.
   */
  simulate(
    rows: Record<string, any>[],
    rules: MappingRule[],
    options?: {
      sourceColumns?: string[];
      destinationColumns?: string[];
      sourceQualityScore?: number | null;
    }
  ): SimulationResult {
    const { result, errors, stats } = transformationEngine.transform(rows, rules);

    // Unmapped destination fields (rules with no source)
    const unmappedFields = rules
      .filter((r) => r.destinationColumn && (!r.sourceColumn || r.sourceColumn === ''))
      .map((r) => r.destinationColumn);

    // Also: destination columns expected but not in any rule
    const mappedDest = new Set(
      rules.filter((r) => r.destinationColumn).map((r) => r.destinationColumn)
    );
    if (options?.destinationColumns) {
      for (const col of options.destinationColumns) {
        if (!mappedDest.has(col) && !unmappedFields.includes(col)) {
          unmappedFields.push(col);
        }
      }
    }

    // Approximate duplicate detection on first mapped identifier-like column
    let duplicateRows = 0;
    const idRule = rules.find(
      (r) =>
        r.sourceColumn &&
        /id|key|code/i.test(r.destinationColumn || '') &&
        !String(r.sourceColumn).includes('+')
    );
    if (idRule?.sourceColumn) {
      const seen = new Map<string, number>();
      for (const row of rows) {
        const v = row[idRule.sourceColumn!];
        if (v == null || String(v).trim() === '') continue;
        const key = String(v).trim().toLowerCase();
        seen.set(key, (seen.get(key) || 0) + 1);
      }
      for (const count of seen.values()) {
        if (count > 1) duplicateRows += count - 1;
      }
    }

    const errorRows = stats.errors;
    const validRows = stats.success;
    const total = stats.total;

    const readinessScore = this.computeReadiness({
      total,
      validRows,
      errorRows,
      duplicateRows,
      unmappedCount: unmappedFields.length,
      totalRules: rules.filter((r) => r.destinationColumn).length,
      mappedRules: rules.filter((r) => r.sourceColumn && r.destinationColumn).length,
      sourceQuality: options?.sourceQualityScore ?? null,
      softWarnings: rules.filter(
        (r) =>
          r.sourceColumn &&
          options?.sourceColumns &&
          !options.sourceColumns.includes(r.sourceColumn) &&
          !String(r.sourceColumn).includes('+')
      ).length,
    });

    const recommendations = this.buildRecommendations({
      total,
      validRows,
      errorRows,
      duplicateRows,
      unmappedFields,
      readinessScore,
      sourceQuality: options?.sourceQualityScore ?? null,
      errors,
    });

    return {
      totalSourceRows: total,
      validRows,
      transformedRows: result.length,
      errorRows,
      duplicateRows,
      unmappedFields,
      rejectedSamples: errors.slice(0, 25).map((e) => ({
        row: e.row,
        column: e.column,
        value: e.value,
        error: e.error,
        suggestion: e.suggestion,
      })),
      readinessScore,
      recommendations,
    };
  }

  private computeReadiness(input: {
    total: number;
    validRows: number;
    errorRows: number;
    duplicateRows: number;
    unmappedCount: number;
    totalRules: number;
    mappedRules: number;
    sourceQuality: number | null;
    softWarnings: number;
  }): number {
    if (input.total === 0) return 0;

    const successRate = (input.validRows / input.total) * 100;
    const coverage =
      input.totalRules > 0 ? (input.mappedRules / input.totalRules) * 100 : 0;
    const qualityPart = input.sourceQuality != null ? input.sourceQuality : 80;

    let score =
      successRate * 0.4 + coverage * 0.3 + qualityPart * 0.2 + 10; // base

    score -= Math.min(25, input.errorRows * 2);
    score -= Math.min(15, input.duplicateRows * 0.5);
    score -= Math.min(20, input.unmappedCount * 4);
    score -= Math.min(10, input.softWarnings * 3);

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  private buildRecommendations(input: {
    total: number;
    validRows: number;
    errorRows: number;
    duplicateRows: number;
    unmappedFields: string[];
    readinessScore: number;
    sourceQuality: number | null;
    errors: Array<{ column: string; error: string }>;
  }): string[] {
    const recs: string[] = [];

    if (input.total === 0) {
      recs.push('Aucune ligne source — vérifiez le fichier source.');
      return recs;
    }

    if (input.readinessScore >= 90) {
      recs.push('Migration prête : le score de préparation est excellent.');
    } else if (input.readinessScore >= 70) {
      recs.push(
        'Migration globalement prête, avec quelques points à revoir avant production.'
      );
    } else if (input.readinessScore >= 50) {
      recs.push(
        'Préparation moyenne — corrigez les erreurs et champs non mappés avant d’exporter.'
      );
    } else {
      recs.push(
        'Score faible — ne lancez pas la migration en production sans correction.'
      );
    }

    if (input.errorRows > 0) {
      recs.push(
        `${input.errorRows} ligne(s) en erreur de transformation — examinez les échantillons et ajustez les règles (dates, formats, splits).`
      );
    }

    if (input.duplicateRows > 0) {
      recs.push(
        `${input.duplicateRows} doublon(s) probable(s) sur l’identifiant — prévoyez une règle de déduplication.`
      );
    }

    if (input.unmappedFields.length > 0) {
      recs.push(
        `Champs destination non alimentés : ${input.unmappedFields.slice(0, 8).join(', ')}${
          input.unmappedFields.length > 8 ? '…' : ''
        }.`
      );
    }

    if (input.sourceQuality != null && input.sourceQuality < 80) {
      recs.push(
        `Qualité source ${input.sourceQuality}/100 — nettoyez les nulls / invalides côté source si possible.`
      );
    }

    const byCol = new Map<string, number>();
    for (const e of input.errors) {
      byCol.set(e.column, (byCol.get(e.column) || 0) + 1);
    }
    const top = [...byCol.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    for (const [col, n] of top) {
      recs.push(`Colonne « ${col} » : ${n} erreur(s) — priorisez ce mapping.`);
    }

    if (recs.length === 1 && input.readinessScore >= 90) {
      recs.push('Vous pouvez procéder à l’export en toute confiance.');
    }

    return recs;
  }
}

export const simulationEngine = new SimulationEngine();
