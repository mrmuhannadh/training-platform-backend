import { Injectable } from '@nestjs/common';
import { promises as fs } from 'fs';

@Injectable()
export class ExtractionService {
  /** Text extraction for AI quiz generation. PPTX and images are not extracted (paste text instead). */
  async extract(filePath: string, type: string): Promise<string | null> {
    try {
      if (type === 'PDF') {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const pdf = require('pdf-parse');
        const data = await pdf(await fs.readFile(filePath));
        return (data.text || '').trim() || null;
      }
      if (type === 'DOCX') {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const mammoth = require('mammoth');
        const res = await mammoth.extractRawText({ path: filePath });
        return (res.value || '').trim() || null;
      }
    } catch {
      return null;
    }
    return null;
  }
}
