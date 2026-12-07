import { typeDetector } from './TypeDetector';
import {
  ColumnProfile,
  DataProfile,
  ProfileIssue,
  SemanticType,
} from '../types';

const SAMPLE_SIZE = 500; // for type detection
const EXAMPLE_COUNT = 5;

export class DataProfiler {
  /**
   * Profile a dataset (array of row objects).
   * Uses sampling for type detection to stay performant on large files.
   */
  profile(rows: Record<string, any>[], columns?: string[]): DataProfile {
    if (!rows || rows.length === 0) {
      return {
        columns: [],
        rowCount: 0,
        columnCount: 0,
        overallQualityScore: 0,
        issues: [{ severity: 'warning', message: 'Empty dataset' }],
        sampleRows: [],
        detectedAt: new Date().toISOString(),
      };
    }

    const cols =
      columns ||
      Object.keys(rows[0] || {}).filter((k) => k !== undefined && k !== null);

    const columnProfiles: ColumnProfile[] = cols.map((col, idx) =>
      this.profileColumn(rows, col, idx)
    );

    const issues = this.collectIssues(columnProfiles, rows.length);
    const overallQualityScore = this.computeOverallScore(columnProfiles);

    return {
      columns: columnProfiles,
      rowCount: rows.length,
      columnCount: cols.length,
      overallQualityScore,
      issues,
      sampleRows: rows.slice(0, 10),
      detectedAt: new Date().toISOString(),
    };
  }

  private profileColumn(
    rows: Record<string, any>[],
    name: string,
    index: number
  ): ColumnProfile {
    const values = rows.map((r) => r[name]);
    const nonNull = values.filter(
      (v) => v !== null && v !== undefined && String(v).trim() !== ''
    );
    const total = values.length;
    const nullCount = total - nonNull.length;

    // Unique / duplicates
    const strValues = nonNull.map((v) => String(v).trim());
    const uniqueSet = new Set(strValues);
    const uniqueCount = uniqueSet.size;
    const duplicateCount = strValues.length - uniqueCount;

    // Type detection on sample
    const sample = nonNull.slice(0, SAMPLE_SIZE);
    const detection = typeDetector.detect(sample, name);

    // Validity based on semantic type
    const { validCount, invalidExamples } = this.validateValues(
      strValues,
      detection.semanticType,
      detection.format
    );
    const validity =
      strValues.length > 0 ? (validCount / strValues.length) * 100 : 100;

    // Length stats
    const lengths = strValues.map((v) => v.length);
    const avgLength =
      lengths.length > 0
        ? lengths.reduce((a, b) => a + b, 0) / lengths.length
        : undefined;
    const maxLength = lengths.length > 0 ? Math.max(...lengths) : undefined;
    const minLength = lengths.length > 0 ? Math.min(...lengths) : undefined;

    // Examples
    const examples = [...uniqueSet].slice(0, EXAMPLE_COUNT);

    // Numeric stats if applicable
    let stats: ColumnProfile['stats'];
    if (detection.technicalType === 'number') {
      const nums = strValues
        .map((v) => parseFloat(v.replace(/[^\d.-]/g, '')))
        .filter((n) => !isNaN(n));
      if (nums.length > 0) {
        const sorted = [...nums].sort((a, b) => a - b);
        stats = {
          min: sorted[0],
          max: sorted[sorted.length - 1],
          mean: nums.reduce((a, b) => a + b, 0) / nums.length,
          median: sorted[Math.floor(sorted.length / 2)],
        };
      }
    }

    const completeness = total > 0 ? ((total - nullCount) / total) * 100 : 0;

    // Quality score: weighted
    const qualityScore = Math.round(
      completeness * 0.35 +
        validity * 0.4 +
        detection.confidence * 0.15 +
        (duplicateCount / Math.max(total, 1) < 0.05 ? 100 : 70) * 0.1
    );

    return {
      name,
      index,
      technicalType: detection.technicalType,
      semanticType: detection.semanticType,
      confidence: detection.confidence,
      format: detection.format,
      nullCount,
      uniqueCount,
      duplicateCount,
      totalCount: total,
      completeness: Math.round(completeness * 10) / 10,
      validity: Math.round(validity * 10) / 10,
      qualityScore: Math.min(100, Math.max(0, qualityScore)),
      avgLength: avgLength !== undefined ? Math.round(avgLength * 10) / 10 : undefined,
      maxLength,
      minLength,
      examples,
      invalidExamples: invalidExamples.slice(0, 5),
      detectedPatterns: detection.patterns,
      stats,
    };
  }

  private validateValues(
    values: string[],
    semantic: SemanticType,
    format?: string
  ): { validCount: number; invalidExamples: string[] } {
    const invalidExamples: string[] = [];
    let validCount = 0;

    const validators: Record<string, (v: string) => boolean> = {
      email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      phone: (v) => {
        const d = v.replace(/\D/g, '');
        return d.length >= 7 && d.length <= 15;
      },
      date: (v) => !isNaN(Date.parse(v)) || /^\d{4}-\d{2}-\d{2}/.test(v) || /^\d{2}\/\d{2}\/\d{4}/.test(v),
      datetime: (v) => !isNaN(Date.parse(v)),
      boolean: (v) =>
        ['true', 'false', 'yes', 'no', 'y', 'n', '1', '0', 'oui', 'non'].includes(
          v.toLowerCase()
        ),
      currency: (v) => /[\d]/.test(v),
      percentage: (v) => /[\d]/.test(v),
      url: (v) => /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}/i.test(v),
      postal_code: (v) =>
        /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/.test(v) || /^\d{5}(-\d{4})?$/.test(v),
      integer: (v) => /^-?\d+$/.test(v.replace(/[,\s]/g, '')),
      decimal: (v) => /^-?\d+([.,]\d+)?$/.test(v.replace(/\s/g, '')),
      uuid: (v) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          v
        ),
    };

    const validator = validators[semantic];
    if (!validator) {
      return { validCount: values.length, invalidExamples: [] };
    }

    for (const v of values) {
      if (validator(v)) {
        validCount++;
      } else if (invalidExamples.length < 10) {
        invalidExamples.push(v);
      }
    }

    return { validCount, invalidExamples };
  }

  private collectIssues(
    columns: ColumnProfile[],
    rowCount: number
  ): ProfileIssue[] {
    const issues: ProfileIssue[] = [];

    for (const col of columns) {
      if (col.completeness < 90) {
        issues.push({
          severity: col.completeness < 50 ? 'error' : 'warning',
          column: col.name,
          message: `Low completeness: ${col.completeness}%`,
          count: col.nullCount,
          suggestion: 'Consider default values or data enrichment',
        });
      }
      if (col.validity < 95 && col.semanticType !== 'text' && col.semanticType !== 'unknown') {
        issues.push({
          severity: col.validity < 80 ? 'error' : 'warning',
          column: col.name,
          message: `Invalid values detected (${col.validity}% valid)`,
          count: Math.round(((100 - col.validity) / 100) * col.totalCount),
          suggestion: 'Review invalid examples and apply cleaning rules',
        });
      }
      if (col.duplicateCount > 0 && col.semanticType === 'identifier') {
        issues.push({
          severity: 'error',
          column: col.name,
          message: `Duplicate identifiers found`,
          count: col.duplicateCount,
          suggestion: 'Deduplicate before migration',
        });
      }
      if (col.qualityScore < 70) {
        issues.push({
          severity: 'warning',
          column: col.name,
          message: `Low quality score: ${col.qualityScore}/100`,
        });
      }
    }

    if (rowCount === 0) {
      issues.push({ severity: 'error', message: 'No rows found in dataset' });
    }

    return issues;
  }

  private computeOverallScore(columns: ColumnProfile[]): number {
    if (columns.length === 0) return 0;
    const avg =
      columns.reduce((s, c) => s + c.qualityScore, 0) / columns.length;
    return Math.round(avg);
  }
}

export const dataProfiler = new DataProfiler();
