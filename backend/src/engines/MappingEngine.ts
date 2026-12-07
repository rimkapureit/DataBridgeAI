import { v4 as uuidv4 } from 'uuid';
import {
  ColumnProfile,
  ComparisonResult,
  Incompatibility,
  MappingRule,
  MatchType,
  TransformationRule,
} from '../types';

/**
 * Intelligent mapping engine.
 * Uses name similarity (Levenshtein + token), semantic type matching,
 * and common naming conventions.
 */
export class MappingEngine {
  generateMappings(
    sourceColumns: ColumnProfile[],
    destColumns: ColumnProfile[]
  ): ComparisonResult {
    const usedSources = new Set<string>();
    const suggested: MappingRule[] = [];
    const exact: MappingRule[] = [];
    const probable: MappingRule[] = [];
    const incompatibilities: Incompatibility[] = [];

    // Score every source × dest pair
    const pairs: Array<{
      src: ColumnProfile;
      dest: ColumnProfile;
      score: number;
      matchType: MatchType;
      transform?: TransformationRule;
      warnings: string[];
    }> = [];

    for (const src of sourceColumns) {
      for (const dest of destColumns) {
        const { score, matchType, transform, warnings } = this.scorePair(
          src,
          dest
        );
        if (score > 0) {
          pairs.push({ src, dest, score, matchType, transform, warnings });
        }
      }
    }

    // Greedy best matches
    pairs.sort((a, b) => b.score - a.score);

    const usedDest = new Set<string>();

    for (const p of pairs) {
      if (usedSources.has(p.src.name) || usedDest.has(p.dest.name)) continue;
      if (p.score < 40) continue;

      const rule: MappingRule = {
        id: uuidv4(),
        sourceColumn: p.src.name,
        destinationColumn: p.dest.name,
        matchType: p.matchType,
        confidence: Math.round(p.score),
        transformation: p.transform || null,
        warnings: p.warnings,
      };

      suggested.push(rule);
      if (p.score >= 95) exact.push(rule);
      else if (p.score >= 70) probable.push(rule);

      usedSources.add(p.src.name);
      usedDest.add(p.dest.name);

      // Type incompatibilities
      if (
        p.src.technicalType !== p.dest.technicalType &&
        p.src.technicalType !== 'null' &&
        p.dest.technicalType !== 'null'
      ) {
        incompatibilities.push({
          sourceColumn: p.src.name,
          destinationColumn: p.dest.name,
          issue: `Type mismatch: ${p.src.technicalType} → ${p.dest.technicalType}`,
          severity: 'warning',
          suggestedFix: p.transform
            ? `Apply transformation: ${p.transform.type}`
            : 'Manual conversion required',
        });
      }
    }

    const missingInDestination = sourceColumns
      .filter((c) => !usedSources.has(c.name))
      .map((c) => c.name);

    const extraInDestination = destColumns
      .filter((c) => !usedDest.has(c.name))
      .map((c) => c.name);

    // Add unmapped destinations as empty rules
    for (const dest of destColumns) {
      if (!usedDest.has(dest.name)) {
        suggested.push({
          id: uuidv4(),
          sourceColumn: null,
          destinationColumn: dest.name,
          matchType: 'no_match',
          confidence: 0,
          transformation: null,
          warnings: ['No source column matched'],
        });
      }
    }

    const readinessScore = this.computeReadiness(
      suggested,
      missingInDestination,
      incompatibilities,
      sourceColumns.length
    );

    return {
      exactMatches: exact,
      probableMatches: probable,
      missingInDestination,
      extraInDestination,
      incompatibilities,
      suggestedMappings: suggested,
      readinessScore,
    };
  }

  private scorePair(
    src: ColumnProfile,
    dest: ColumnProfile
  ): {
    score: number;
    matchType: MatchType;
    transform?: TransformationRule;
    warnings: string[];
  } {
    const warnings: string[] = [];
    let score = 0;
    let matchType: MatchType = 'no_match';
    let transform: TransformationRule | undefined;

    const srcNorm = this.normalizeName(src.name);
    const destNorm = this.normalizeName(dest.name);

    // 1. Exact name match
    if (srcNorm === destNorm) {
      score = 100;
      matchType = 'exact_match';
    } else {
      // 2. Token / substring similarity
      const nameSim = this.nameSimilarity(srcNorm, destNorm);
      if (nameSim >= 0.85) {
        score = 90 + nameSim * 5;
        matchType = 'name_match';
      } else if (nameSim >= 0.6) {
        score = 60 + nameSim * 20;
        matchType = 'name_match';
      }

      // Common aliases
      const aliasScore = this.aliasScore(srcNorm, destNorm);
      if (aliasScore > score) {
        score = aliasScore;
        matchType = 'semantic_match';
      }
    }

    // 3. Semantic type boost
    if (src.semanticType === dest.semanticType && src.semanticType !== 'unknown' && src.semanticType !== 'text') {
      score = Math.min(100, score + 15);
      if (matchType === 'no_match') matchType = 'semantic_match';
    }

    // 4. Type conversion needed?
    if (src.technicalType !== dest.technicalType) {
      if (src.semanticType === 'date' && dest.semanticType === 'date') {
        transform = {
          type: 'formatDate',
          params: {
            from: src.format || 'YYYY-MM-DD',
            to: dest.format || 'YYYY-MM-DD',
          },
        };
        matchType = 'transformation_required';
        score = Math.max(score, 75);
        warnings.push(`Date format conversion: ${src.format} → ${dest.format}`);
      } else if (src.technicalType === 'number' && dest.technicalType === 'string') {
        transform = { type: 'toString' };
        matchType = 'type_conversion';
      } else if (src.technicalType === 'string' && dest.technicalType === 'number') {
        transform = { type: 'toNumber' };
        matchType = 'type_conversion';
        warnings.push('String to number conversion may fail on non-numeric values');
      }
    }

    // 5. Special common patterns
    if (
      (srcNorm.includes('firstname') || srcNorm.includes('first_name')) &&
      (destNorm.includes('fullname') || destNorm.includes('full_name') || destNorm === 'name')
    ) {
      // Will be handled as calculated field later
      score = Math.max(score, 50);
    }

    return { score: Math.min(100, score), matchType, transform, warnings };
  }

  private normalizeName(name: string): string {
    return name
      .toLowerCase()
      .replace(/[_\-\s\.]+/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  private nameSimilarity(a: string, b: string): number {
    if (a === b) return 1;
    if (a.includes(b) || b.includes(a)) return 0.85;
    const dist = this.levenshtein(a, b);
    const maxLen = Math.max(a.length, b.length);
    return 1 - dist / maxLen;
  }

  private levenshtein(a: string, b: string): number {
    const m = a.length;
    const n = b.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () =>
      Array(n + 1).fill(0)
    );
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        dp[i][j] =
          a[i - 1] === b[j - 1]
            ? dp[i - 1][j - 1]
            : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
    return dp[m][n];
  }

  private aliasScore(src: string, dest: string): number {
    const aliases: Record<string, string[]> = {
      id: ['id', 'identifier', 'key', 'pk', 'uuid', 'guid', 'customerid', 'userid', 'custid'],
      firstname: ['firstname', 'first', 'fname', 'givenname', 'prenom'],
      lastname: ['lastname', 'last', 'lname', 'surname', 'familyname', 'nom'],
      fullname: ['fullname', 'name', 'displayname', 'completename'],
      email: ['email', 'emailaddress', 'mail', 'courriel', 'e-mail'],
      phone: ['phone', 'phonenumber', 'tel', 'telephone', 'mobile', 'cell'],
      birthdate: ['birthdate', 'dateofbirth', 'dob', 'birthday', 'naissance'],
      address: ['address', 'street', 'adresse'],
      city: ['city', 'ville', 'town'],
      country: ['country', 'pays', 'nation'],
      created: ['created', 'createdat', 'creationdate', 'datecreated'],
      updated: ['updated', 'updatedat', 'modificationdate', 'lastmodified'],
    };

    for (const group of Object.values(aliases)) {
      const srcIn = group.some((a) => src.includes(a) || a.includes(src));
      const destIn = group.some((a) => dest.includes(a) || a.includes(dest));
      if (srcIn && destIn) return 88;
    }
    return 0;
  }

  private computeReadiness(
    rules: MappingRule[],
    missing: string[],
    incompat: Incompatibility[],
    totalSource: number
  ): number {
    const mapped = rules.filter((r) => r.sourceColumn && r.confidence >= 50).length;
    const coverage = totalSource > 0 ? (mapped / totalSource) * 100 : 0;
    const errorPenalty = incompat.filter((i) => i.severity === 'error').length * 8;
    const warnPenalty = incompat.filter((i) => i.severity === 'warning').length * 3;
    const missingPenalty = missing.length * 5;
    return Math.max(
      0,
      Math.min(100, Math.round(coverage - errorPenalty - warnPenalty - missingPenalty))
    );
  }

  /**
   * Suggest calculated fields (e.g. FirstName + LastName → FullName)
   */
  suggestCalculated(
    sourceColumns: ColumnProfile[],
    destColumns: ColumnProfile[]
  ): MappingRule[] {
    const results: MappingRule[] = [];
    const srcNames = sourceColumns.map((c) => this.normalizeName(c.name));

    for (const dest of destColumns) {
      const d = this.normalizeName(dest.name);
      if (d.includes('fullname') || d === 'name') {
        const firstIdx = srcNames.findIndex(
          (n) => n.includes('firstname') || n === 'first' || n === 'fname'
        );
        const lastIdx = srcNames.findIndex(
          (n) => n.includes('lastname') || n === 'last' || n === 'lname' || n === 'surname'
        );
        if (firstIdx >= 0 && lastIdx >= 0) {
          results.push({
            id: uuidv4(),
            sourceColumn: `${sourceColumns[firstIdx].name} + ${sourceColumns[lastIdx].name}`,
            destinationColumn: dest.name,
            matchType: 'transformation_required',
            confidence: 92,
            transformation: {
              type: 'concatenate',
              params: {
                columns: [sourceColumns[firstIdx].name, sourceColumns[lastIdx].name],
                separator: ' ',
              },
            },
            warnings: [],
          });
        }
      }
    }
    return results;
  }
}

export const mappingEngine = new MappingEngine();
