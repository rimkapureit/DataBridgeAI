export type SemanticType =
  | 'email'
  | 'phone'
  | 'date'
  | 'datetime'
  | 'currency'
  | 'percentage'
  | 'postal_code'
  | 'url'
  | 'boolean'
  | 'integer'
  | 'decimal'
  | 'uuid'
  | 'identifier'
  | 'text'
  | 'unknown';

export type TechnicalType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'null'
  | 'mixed';

export interface ColumnProfile {
  name: string;
  index: number;
  technicalType: TechnicalType;
  semanticType: SemanticType;
  confidence: number; // 0-100
  format?: string;
  nullCount: number;
  uniqueCount: number;
  duplicateCount: number;
  totalCount: number;
  completeness: number; // 0-100
  validity: number; // 0-100
  qualityScore: number; // 0-100
  avgLength?: number;
  maxLength?: number;
  minLength?: number;
  examples: string[];
  invalidExamples: string[];
  detectedPatterns: string[];
  stats?: {
    min?: number;
    max?: number;
    mean?: number;
    median?: number;
  };
}

export interface DataProfile {
  columns: ColumnProfile[];
  rowCount: number;
  columnCount: number;
  overallQualityScore: number;
  issues: ProfileIssue[];
  sampleRows: Record<string, any>[];
  detectedAt: string;
}

export interface ProfileIssue {
  severity: 'error' | 'warning' | 'info';
  column?: string;
  message: string;
  count?: number;
  suggestion?: string;
}

export type MatchType =
  | 'exact_match'
  | 'name_match'
  | 'semantic_match'
  | 'type_conversion'
  | 'transformation_required'
  | 'manual_mapping'
  | 'no_match';

export interface MappingRule {
  id: string;
  sourceColumn: string | null;
  destinationColumn: string;
  matchType: MatchType;
  confidence: number;
  transformation?: TransformationRule | null;
  warnings: string[];
  isManual?: boolean;
}

export interface TransformationRule {
  type: string;
  params?: Record<string, any>;
  expression?: string; // for complex / calculated fields
}

export interface ComparisonResult {
  exactMatches: MappingRule[];
  probableMatches: MappingRule[];
  missingInDestination: string[];
  extraInDestination: string[];
  incompatibilities: Incompatibility[];
  suggestedMappings: MappingRule[];
  readinessScore: number;
}

export interface Incompatibility {
  sourceColumn: string;
  destinationColumn: string;
  issue: string;
  severity: 'error' | 'warning';
  suggestedFix?: string;
}

export interface SimulationResult {
  totalSourceRows: number;
  validRows: number;
  transformedRows: number;
  errorRows: number;
  duplicateRows: number;
  unmappedFields: string[];
  rejectedSamples: Array<{
    row: number;
    column: string;
    value: any;
    error: string;
    suggestion?: string;
  }>;
  readinessScore: number;
  recommendations: string[];
}

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  tenantId: string;
}
