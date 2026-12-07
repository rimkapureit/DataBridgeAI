import { MappingRule, TransformationRule } from '../types';

export class TransformationEngine {
  /**
   * Apply a set of mapping rules + transformations to a list of rows.
   * Returns transformed rows + error details.
   */
  transform(
    rows: Record<string, any>[],
    rules: MappingRule[]
  ): {
    result: Record<string, any>[];
    errors: Array<{
      row: number;
      column: string;
      value: any;
      error: string;
      suggestion?: string;
    }>;
    stats: {
      total: number;
      success: number;
      errors: number;
    };
  } {
    const result: Record<string, any>[] = [];
    const errors: Array<{
      row: number;
      column: string;
      value: any;
      error: string;
      suggestion?: string;
    }> = [];

    for (let i = 0; i < rows.length; i++) {
      const src = rows[i];
      const dest: Record<string, any> = {};
      let rowHasError = false;

      for (const rule of rules) {
        if (!rule.destinationColumn) continue;

        try {
          let value: any = null;

          if (rule.transformation?.type === 'concatenate') {
            const cols = rule.transformation.params?.columns as string[];
            const sep = rule.transformation.params?.separator ?? ' ';
            value = cols
              .map((c) => (src[c] != null ? String(src[c]).trim() : ''))
              .filter(Boolean)
              .join(sep);
          } else if (rule.sourceColumn && rule.sourceColumn.includes(' + ')) {
            // Fallback for calculated expressed as "A + B"
            const parts = rule.sourceColumn.split('+').map((p) => p.trim());
            value = parts
              .map((c) => (src[c] != null ? String(src[c]).trim() : ''))
              .filter(Boolean)
              .join(' ');
          } else if (rule.sourceColumn) {
            value = src[rule.sourceColumn];
          }

          // Apply transformation if present
          if (rule.transformation && value != null) {
            value = this.applyTransform(value, rule.transformation);
          }

          dest[rule.destinationColumn] = value ?? null;
        } catch (err: any) {
          rowHasError = true;
          errors.push({
            row: i + 1,
            column: rule.destinationColumn,
            value: rule.sourceColumn ? src[rule.sourceColumn] : null,
            error: err.message || 'Transformation failed',
            suggestion: 'Check transformation rule or source value',
          });
          dest[rule.destinationColumn] = null;
        }
      }

      result.push(dest);
    }

    return {
      result,
      errors,
      stats: {
        total: rows.length,
        success: rows.length - new Set(errors.map((e) => e.row)).size,
        errors: new Set(errors.map((e) => e.row)).size,
      },
    };
  }

  applyTransform(value: any, rule: TransformationRule): any {
    const str = value == null ? '' : String(value);
    const params = rule.params || {};

    switch (rule.type) {
      case 'uppercase':
        return str.toUpperCase();
      case 'lowercase':
        return str.toLowerCase();
      case 'trim':
        return str.trim();
      case 'replace':
        return str.replace(
          new RegExp(params.search || '', params.flags || 'g'),
          params.replacement ?? ''
        );
      case 'substring':
        return str.substring(params.start ?? 0, params.end);
      case 'removeAccents':
        return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      case 'removeSpecialChars':
        return str.replace(/[^a-zA-Z0-9\s]/g, '');
      case 'toString':
        return String(value);
      case 'toNumber': {
        const cleaned = str.replace(/[^\d.-]/g, '').replace(',', '.');
        const n = parseFloat(cleaned);
        if (isNaN(n)) throw new Error(`Cannot convert "${str}" to number`);
        return n;
      }
      case 'round':
        return Math.round(Number(value) * Math.pow(10, params.decimals ?? 0)) /
          Math.pow(10, params.decimals ?? 0);
      case 'default':
        return value == null || str.trim() === '' ? params.value : value;
      case 'formatDate':
        return this.formatDate(str, params.from, params.to);
      case 'concatenate':
        // already handled upstream
        return value;
      case 'split': {
        // Split a combined value (e.g. full name) into parts
        // params.separator: default space
        // params.index: 0 | 1 | "first" | "last" | -1
        //   first / 0  → first token (prénom)
        //   last  / -1 → last token (nom de famille)
        //   1, 2…      → n-th token (0-based)
        const sep = params.separator ?? ' ';
        const parts = str
          .trim()
          .split(sep)
          .map((p: string) => p.trim())
          .filter(Boolean);

        if (parts.length === 0) return '';

        const idx = params.index;
        if (idx === 'first' || idx === 0 || idx === '0') {
          return parts[0];
        }
        if (idx === 'last' || idx === -1 || idx === '-1') {
          return parts[parts.length - 1];
        }
        const n = typeof idx === 'number' ? idx : parseInt(String(idx ?? 0), 10);
        if (Number.isNaN(n)) return parts[0];
        // negative index from end
        if (n < 0) return parts[parts.length + n] ?? '';
        return parts[n] ?? '';
      }
      case 'normalizePhone': {
        const hasPlus = str.trim().startsWith('+');
        const digits = str.replace(/\D/g, '');
        return hasPlus ? `+${digits}` : digits;
      }
      case 'normalizePostalCA': {
        const cleaned = str.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (cleaned.length !== 6) {
          return cleaned.length > 0 ? cleaned : str.trim().toUpperCase();
        }
        return `${cleaned.slice(0, 3)} ${cleaned.slice(3)}`;
      }
      default:
        return value;
    }
  }

  private formatDate(value: string, from?: string, to?: string): string {
    // Simple robust date parser
    let date: Date | null = null;

    // Try native
    const native = new Date(value);
    if (!isNaN(native.getTime())) {
      date = native;
    } else {
      // Try common formats
      const ddmmyyyy = value.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
      if (ddmmyyyy) {
        date = new Date(+ddmmyyyy[3], +ddmmyyyy[2] - 1, +ddmmyyyy[1]);
      }
      const yyyymmdd = value.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
      if (yyyymmdd) {
        date = new Date(+yyyymmdd[1], +yyyymmdd[2] - 1, +yyyymmdd[3]);
      }
    }

    if (!date || isNaN(date.getTime())) {
      throw new Error(`Invalid date: ${value}`);
    }

    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');

    const target = to || 'YYYY-MM-DD';
    return target
      .replace('YYYY', String(yyyy))
      .replace('MM', mm)
      .replace('DD', dd)
      .replace('YY', String(yyyy).slice(-2));
  }

  /**
   * Preview transformation on a sample of rows.
   */
  preview(
    rows: Record<string, any>[],
    rules: MappingRule[],
    limit = 20
  ): {
    before: Record<string, any>[];
    after: Record<string, any>[];
    errors: any[];
  } {
    const sample = rows.slice(0, limit);
    const { result, errors } = this.transform(sample, rules);
    return {
      before: sample,
      after: result,
      errors,
    };
  }
}

export const transformationEngine = new TransformationEngine();
