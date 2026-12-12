import { BadGatewayException, Injectable } from '@nestjs/common';
import { AiService } from './ai.service';

export interface SourceText { id: string; title: string; text: string }
export interface GenOptions { count: number; difficulty: 'EASY' | 'MEDIUM' | 'HARD'; types: ('MCQ' | 'TRUE_FALSE')[] }
export interface GeneratedQuestion {
  type: 'MCQ' | 'TRUE_FALSE'; text: string; options: string[]; correctAnswer: string;
  explanation: string; difficulty: 'EASY' | 'MEDIUM' | 'HARD'; materialId: string | null;
}

const MAX_CHARS = 24000;

@Injectable()
export class QuizGeneratorService {
  constructor(private ai: AiService) {}

  async generate(sources: SourceText[], opts: GenOptions): Promise<GeneratedQuestion[]> {
    const per = Math.floor(MAX_CHARS / sources.length);
    const material = sources.map((s) => `### [${s.id}] ${s.title}\n${s.text.slice(0, per)}`).join('\n\n');

    const system =
      'You write workplace training quizzes. Use ONLY the supplied material; never add outside facts. ' +
      'Reply with JSON only, no commentary.';
    const user = `Create ${opts.count} ${opts.difficulty} questions. Allowed types: ${opts.types.join(', ')}.
Rules:
- MCQ: exactly 4 options, exactly one correct, "correctAnswer" must equal one option exactly.
- TRUE_FALSE: options must be ["True","False"].
- Each question needs a short "explanation" grounded in the material and "sourceId" (the id in brackets of the material it came from).
Return: {"questions":[{"type":"MCQ","text":"...","options":["..."],"correctAnswer":"...","explanation":"...","sourceId":"..."}]}

MATERIAL:
${material}`;

    const raw = await this.ai.completeJson(system, user);
    const ids = new Set(sources.map((s) => s.id));
    const out: GeneratedQuestion[] = [];
    for (const q of raw?.questions ?? []) {
      if (!q?.text || !Array.isArray(q.options) || !opts.types.includes(q.type)) continue;
      if (q.type === 'TRUE_FALSE') q.options = ['True', 'False'];
      if (q.type === 'MCQ' && q.options.length !== 4) continue;
      if (!q.options.includes(q.correctAnswer)) continue;
      out.push({
        type: q.type, text: String(q.text), options: q.options.map(String), correctAnswer: String(q.correctAnswer),
        explanation: String(q.explanation ?? ''), difficulty: opts.difficulty, materialId: ids.has(q.sourceId) ? q.sourceId : null,
      });
    }
    if (out.length === 0) throw new BadGatewayException('The AI did not return usable questions. Try again.');
    return out.slice(0, opts.count);
  }
}
