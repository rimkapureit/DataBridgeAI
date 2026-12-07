import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';
import * as XLSX from 'xlsx';

export interface ParsedFile {
  rows: Record<string, any>[];
  columns: string[];
  rowCount: number;
  meta: {
    sheetName?: string;
    encoding?: string;
    delimiter?: string;
  };
}

export class FileConnector {
  /**
   * Parse uploaded file based on extension / mime.
   * Streams conceptually via reading but loads into memory for MVP.
   * For very large files, caller should use batching.
   */
  async parse(
    filePath: string,
    options: {
      sheetName?: string;
      delimiter?: string;
      encoding?: string;
      maxRows?: number;
    } = {}
  ): Promise<ParsedFile> {
    const ext = path.extname(filePath).toLowerCase();

    switch (ext) {
      case '.csv':
      case '.txt':
        return this.parseCsv(filePath, options);
      case '.xlsx':
      case '.xls':
        return this.parseXlsx(filePath, options);
      case '.json':
        return this.parseJson(filePath, options);
      default:
        throw new Error(`Unsupported file type: ${ext}`);
    }
  }

  private parseCsv(
    filePath: string,
    options: { delimiter?: string; encoding?: string; maxRows?: number }
  ): ParsedFile {
    const content = fs.readFileSync(filePath, {
      encoding: (options.encoding as BufferEncoding) || 'utf-8',
    });

    // Auto-detect delimiter if not provided
    const delimiter = options.delimiter || this.detectDelimiter(content);

    const records = parse(content, {
      columns: true,
      skip_empty_lines: true,
      delimiter,
      relax_column_count: true,
      trim: true,
      to: options.maxRows,
    }) as Record<string, any>[];

    const columns =
      records.length > 0 ? Object.keys(records[0]) : ([] as string[]);

    return {
      rows: records,
      columns,
      rowCount: records.length,
      meta: { delimiter, encoding: options.encoding || 'utf-8' },
    };
  }

  private parseXlsx(
    filePath: string,
    options: { sheetName?: string; maxRows?: number }
  ): ParsedFile {
    const workbook = XLSX.readFile(filePath, {
      cellDates: true,
      dense: false,
    });

    const sheetName =
      options.sheetName || workbook.SheetNames[0];
    if (!workbook.SheetNames.includes(sheetName)) {
      throw new Error(
        `Sheet "${sheetName}" not found. Available: ${workbook.SheetNames.join(', ')}`
      );
    }

    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, {
      defval: null,
      raw: false,
    });

    const limited = options.maxRows ? rows.slice(0, options.maxRows) : rows;
    const columns =
      limited.length > 0 ? Object.keys(limited[0]) : ([] as string[]);

    return {
      rows: limited,
      columns,
      rowCount: limited.length,
      meta: { sheetName },
    };
  }

  private parseJson(
    filePath: string,
    options: { maxRows?: number }
  ): ParsedFile {
    const content = fs.readFileSync(filePath, 'utf-8');
    let data = JSON.parse(content);

    if (!Array.isArray(data)) {
      // Try common wrappers
      if (data.data && Array.isArray(data.data)) data = data.data;
      else if (data.records && Array.isArray(data.records)) data = data.records;
      else if (data.items && Array.isArray(data.items)) data = data.items;
      else throw new Error('JSON must be an array of objects or contain a data/records/items array');
    }

    const limited = options.maxRows ? data.slice(0, options.maxRows) : data;
    const columns =
      limited.length > 0 ? Object.keys(limited[0]) : ([] as string[]);

    return {
      rows: limited,
      columns,
      rowCount: limited.length,
      meta: {},
    };
  }

  private detectDelimiter(content: string): string {
    const firstLine = content.split(/\r?\n/)[0] || '';
    const counts: Record<string, number> = {
      ',': (firstLine.match(/,/g) || []).length,
      ';': (firstLine.match(/;/g) || []).length,
      '\t': (firstLine.match(/\t/g) || []).length,
      '|': (firstLine.match(/\|/g) || []).length,
    };
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ',';
  }

  /**
   * Export rows to file.
   */
  async export(
    rows: Record<string, any>[],
    outputPath: string,
    format: 'csv' | 'xlsx' | 'json'
  ): Promise<string> {
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    switch (format) {
      case 'csv': {
        if (rows.length === 0) {
          fs.writeFileSync(outputPath, '');
          return outputPath;
        }
        const headers = Object.keys(rows[0]);
        const lines = [
          headers.join(','),
          ...rows.map((r) =>
            headers
              .map((h) => {
                const v = r[h] == null ? '' : String(r[h]);
                return v.includes(',') || v.includes('"') || v.includes('\n')
                  ? `"${v.replace(/"/g, '""')}"`
                  : v;
              })
              .join(',')
          ),
        ];
        fs.writeFileSync(outputPath, lines.join('\n'), 'utf-8');
        break;
      }
      case 'xlsx': {
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Data');
        XLSX.writeFile(wb, outputPath);
        break;
      }
      case 'json': {
        fs.writeFileSync(outputPath, JSON.stringify(rows, null, 2), 'utf-8');
        break;
      }
      default:
        throw new Error(`Unsupported export format: ${format}`);
    }

    return outputPath;
  }
}

export const fileConnector = new FileConnector();
