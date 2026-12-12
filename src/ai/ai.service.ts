import { BadGatewayException, Injectable, ServiceUnavailableException } from '@nestjs/common';

/**
 * Provider-independent LLM client. Talks to any OpenAI-compatible /chat/completions endpoint
 * (OpenAI, Gemini's OpenAI-compatible endpoint, Ollama, LM Studio...). Switch via .env only.
 */
@Injectable()
export class AiService {
  async completeJson(system: string, user: string): Promise<any> {
    const key = process.env.AI_API_KEY;
    const base = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    if (!key && !base.includes('localhost')) throw new ServiceUnavailableException('AI_API_KEY is not configured');

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key || 'none'}` },
      body: JSON.stringify({
        model: process.env.AI_MODEL || 'gpt-4o-mini',
        temperature: 0.3,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new BadGatewayException(`AI provider error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data: any = await res.json();
    const text: string = data.choices?.[0]?.message?.content ?? '';
    try {
      return JSON.parse(text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim());
    } catch {
      throw new BadGatewayException('AI returned invalid JSON. Try again.');
    }
  }
}
