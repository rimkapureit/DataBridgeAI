import { SemanticType, TechnicalType } from '../types';

interface DetectionResult {
  semanticType: SemanticType;
  technicalType: TechnicalType;
  confidence: number;
  format?: string;
  patterns: string[];
}

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const PHONE_RE = /^[\+]?[(]?[0-9]{1,4}[)]?[-\s\.]?[(]?[0-9]{1,4}[)]?[-\s\.]?[0-9]{1,9}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const URL_RE = /^(https?:\/\/)?([\da-z\.-]+)\.([a-z\.]{2,6})([\/\w \.-]*)*\/?$/i;
const POSTAL_CA_RE = /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/;
const POSTAL_US_RE = /^\d{5}(-\d{4})?$/;
const CURRENCY_RE = /^[\$€£¥]?\s?-?\d{1,3}([,\s]\d{3})*(\.\d{1,4})?$|^-?\d+(\.\d{1,4})?\s?[\$€£¥]$/;
const PERCENT_RE = /^-?\d+(\.\d+)?\s?%$/;
const BOOLEAN_VALUES = new Set(['true', 'false', 'yes', 'no', 'y', 'n', '1', '0', 'oui', 'non']);
const DATE_FORMATS = [
  { re: /^\d{4}-\d{2}-\d{2}$/, format: 'YYYY-MM-DD' },
  { re: /^\d{2}\/\d{2}\/\d{4}$/, format: 'DD/MM/YYYY' },
  { re: /^\d{2}-\d{2}-\d{4}$/, format: 'DD-MM-YYYY' },
  { re: /^\d{4}\/\d{2}\/\d{2}$/, format: 'YYYY/MM/DD' },
  { re: /^\d{2}\.\d{2}\.\d{4}$/, format: 'DD.MM.YYYY' },
  { re: /^\d{1,2}\/\d{1,2}\/\d{2,4}$/, format: 'M/D/YYYY' },
];

export class TypeDetector {
  /**
   * Detect semantic + technical type from a sample of values.
   * Deterministic rules first, confidence based on match rate.
   */
  detect(values: any[], columnName?: string): DetectionResult {
    const clean = values
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
      .map((v) => String(v).trim());

    if (clean.length === 0) {
      return {
        semanticType: 'unknown',
        technicalType: 'null',
        confidence: 0,
        patterns: [],
      };
    }

    // Name-based hints boost confidence
    const nameHint = this.getNameHint(columnName || '');

    // Try semantic detectors in priority order
    const detectors: Array<() => DetectionResult | null> = [
      () => this.detectBoolean(clean),
      () => this.detectEmail(clean),
      () => this.detectPhone(clean),
      () => this.detectUuid(clean),
      () => this.detectUrl(clean),
      () => this.detectPostal(clean),
      () => this.detectCurrency(clean),
      () => this.detectPercentage(clean),
      () => this.detectDate(clean),
      () => this.detectNumber(clean),
      () => this.detectIdentifier(clean, columnName),
    ];

    for (const det of detectors) {
      const result = det();
      if (result && result.confidence >= 60) {
        // Boost if name matches
        if (nameHint && nameHint === result.semanticType) {
          result.confidence = Math.min(100, result.confidence + 15);
        }
        return result;
      }
    }

    // Fallback text
    const avgLen = clean.reduce((s, v) => s + v.length, 0) / clean.length;
    return {
      semanticType: 'text',
      technicalType: 'string',
      confidence: 70,
      patterns: [`avg_len=${avgLen.toFixed(1)}`],
    };
  }

  private matchRate(values: string[], predicate: (v: string) => boolean): number {
    if (values.length === 0) return 0;
    const matches = values.filter(predicate).length;
    return (matches / values.length) * 100;
  }

  private detectBoolean(values: string[]): DetectionResult | null {
    const rate = this.matchRate(values, (v) => BOOLEAN_VALUES.has(v.toLowerCase()));
    if (rate >= 80) {
      return {
        semanticType: 'boolean',
        technicalType: 'boolean',
        confidence: Math.round(rate),
        patterns: ['true/false/yes/no'],
      };
    }
    return null;
  }

  private detectEmail(values: string[]): DetectionResult | null {
    const rate = this.matchRate(values, (v) => EMAIL_RE.test(v));
    if (rate >= 70) {
      return {
        semanticType: 'email',
        technicalType: 'string',
        confidence: Math.round(rate),
        format: 'email',
        patterns: ['email'],
      };
    }
    return null;
  }

  private detectPhone(values: string[]): DetectionResult | null {
    const rate = this.matchRate(values, (v) => {
      const digits = v.replace(/\D/g, '');
      return digits.length >= 7 && digits.length <= 15 && PHONE_RE.test(v);
    });
    if (rate >= 70) {
      return {
        semanticType: 'phone',
        technicalType: 'string',
        confidence: Math.round(rate),
        format: 'phone',
        patterns: ['phone'],
      };
    }
    return null;
  }

  private detectUuid(values: string[]): DetectionResult | null {
    const rate = this.matchRate(values, (v) => UUID_RE.test(v));
    if (rate >= 80) {
      return {
        semanticType: 'uuid',
        technicalType: 'string',
        confidence: Math.round(rate),
        format: 'uuid',
        patterns: ['uuid'],
      };
    }
    return null;
  }

  private detectUrl(values: string[]): DetectionResult | null {
    const rate = this.matchRate(values, (v) => URL_RE.test(v) && v.includes('.'));
    if (rate >= 70) {
      return {
        semanticType: 'url',
        technicalType: 'string',
        confidence: Math.round(rate),
        format: 'url',
        patterns: ['url'],
      };
    }
    return null;
  }

  private detectPostal(values: string[]): DetectionResult | null {
    const caRate = this.matchRate(values, (v) => POSTAL_CA_RE.test(v));
    const usRate = this.matchRate(values, (v) => POSTAL_US_RE.test(v));
    if (caRate >= 70) {
      return {
        semanticType: 'postal_code',
        technicalType: 'string',
        confidence: Math.round(caRate),
        format: 'CA',
        patterns: ['postal_ca'],
      };
    }
    if (usRate >= 70) {
      return {
        semanticType: 'postal_code',
        technicalType: 'string',
        confidence: Math.round(usRate),
        format: 'US',
        patterns: ['postal_us'],
      };
    }
    return null;
  }

  private detectCurrency(values: string[]): DetectionResult | null {
    const rate = this.matchRate(values, (v) => CURRENCY_RE.test(v.replace(/\s/g, '')));
    if (rate >= 70) {
      return {
        semanticType: 'currency',
        technicalType: 'number',
        confidence: Math.round(rate),
        format: 'currency',
        patterns: ['currency'],
      };
    }
    return null;
  }

  private detectPercentage(values: string[]): DetectionResult | null {
    const rate = this.matchRate(values, (v) => PERCENT_RE.test(v));
    if (rate >= 70) {
      return {
        semanticType: 'percentage',
        technicalType: 'number',
        confidence: Math.round(rate),
        format: 'percentage',
        patterns: ['percentage'],
      };
    }
    return null;
  }

  private detectDate(values: string[]): DetectionResult | null {
    for (const { re, format } of DATE_FORMATS) {
      const rate = this.matchRate(values, (v) => re.test(v));
      if (rate >= 70) {
        // Basic validity check for a few
        const validRate = this.matchRate(values, (v) => {
          if (!re.test(v)) return false;
          return this.isPlausibleDate(v, format);
        });
        if (validRate >= 60) {
          return {
            semanticType: format.includes('HH') ? 'datetime' : 'date',
            technicalType: 'date',
            confidence: Math.round(validRate),
            format,
            patterns: [format],
          };
        }
      }
    }
    return null;
  }

  private isPlausibleDate(value: string, format: string): boolean {
    try {
      let d: Date;
      if (format === 'YYYY-MM-DD') {
        d = new Date(value);
      } else if (format.startsWith('DD')) {
        const parts = value.split(/[\/\-\.]/);
        d = new Date(+parts[2], +parts[1] - 1, +parts[0]);
      } else {
        d = new Date(value);
      }
      return !isNaN(d.getTime()) && d.getFullYear() > 1900 && d.getFullYear() < 2100;
    } catch {
      return false;
    }
  }

  private detectNumber(values: string[]): DetectionResult | null {
    const numeric = values.filter((v) => {
      const cleaned = v.replace(/[,\s]/g, '').replace(',', '.');
      return !isNaN(Number(cleaned)) && cleaned !== '';
    });
    const rate = (numeric.length / values.length) * 100;
    if (rate >= 85) {
      const hasDecimal = numeric.some((v) => v.includes('.') || v.includes(','));
      return {
        semanticType: hasDecimal ? 'decimal' : 'integer',
        technicalType: 'number',
        confidence: Math.round(rate),
        patterns: [hasDecimal ? 'decimal' : 'integer'],
      };
    }
    return null;
  }

  private detectIdentifier(values: string[], columnName?: string): DetectionResult | null {
    const name = (columnName || '').toLowerCase();
    if (
      name.includes('id') ||
      name.includes('code') ||
      name.includes('key') ||
      name.includes('ref')
    ) {
      const uniqueRatio = new Set(values).size / values.length;
      if (uniqueRatio > 0.9) {
        return {
          semanticType: 'identifier',
          technicalType: 'string',
          confidence: 75,
          patterns: ['high_cardinality'],
        };
      }
    }
    return null;
  }

  private getNameHint(name: string): SemanticType | null {
    const n = name.toLowerCase().replace(/[_\-\s]/g, '');
    if (n.includes('email') || n.includes('mail')) return 'email';
    if (n.includes('phone') || n.includes('tel') || n.includes('mobile')) return 'phone';
    if (n.includes('date') || n.includes('birth') || n.includes('created') || n.includes('updated'))
      return 'date';
    if (n.includes('url') || n.includes('website') || n.includes('link')) return 'url';
    if (n.includes('price') || n.includes('amount') || n.includes('salary') || n.includes('cost'))
      return 'currency';
    if (n.includes('percent') || n.includes('rate')) return 'percentage';
    if (n.includes('postal') || n.includes('zip')) return 'postal_code';
    if (n.includes('active') || n.includes('enabled') || n.includes('flag')) return 'boolean';
    return null;
  }
}

export const typeDetector = new TypeDetector();
