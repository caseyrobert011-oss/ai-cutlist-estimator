import OpenAI from 'openai';
import { withRetry } from '../utils/retry.js';
import { logger } from '../utils/logger.js';
import { SYSTEM_PROMPT, JSON_RETRY_PROMPT, buildUserMessage, buildPageInfo } from './prompt-builder.js';
import { safeValidateCutList } from './response-validator.js';
import type { CutList } from '../types/cutlist.js';

const MODEL = 'gpt-4o';

export class ClaudeClient {
  private client: OpenAI;

  constructor() {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY environment variable is required');
    this.client = new OpenAI({ apiKey });
  }

  async extractFromImage(
    imageBase64: string,
    mediaType: 'image/png' | 'image/jpeg' | 'image/webp',
    pageNumber: number,
    totalPages: number
  ): Promise<CutList> {
    const pageInfo = buildPageInfo(pageNumber, totalPages);
    const userMessage = buildUserMessage(pageInfo);

    return withRetry(
      async () => this._callWithJsonRetry(imageBase64, mediaType, userMessage),
      { maxAttempts: 3, baseDelayMs: 2000 }
    );
  }

  private async _callWithJsonRetry(
    imageBase64: string,
    mediaType: 'image/png' | 'image/jpeg' | 'image/webp',
    userMessage: string
  ): Promise<CutList> {
    const dataUrl = `data:${mediaType};base64,${imageBase64}`;

    const response = await this.client.chat.completions.create({
      model: MODEL,
      max_tokens: 4096,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
            { type: 'text', text: userMessage },
          ],
        },
      ],
    });

    const text = response.choices[0]?.message?.content ?? '';
    logger.debug({ responseText: text.slice(0, 200) }, 'Raw OpenAI response');

    let parsed: unknown;
    try {
      parsed = JSON.parse(this._extractJson(text));
    } catch {
      logger.warn('JSON parse failed, retrying with explicit JSON prompt');
      const retryResponse = await this.client.chat.completions.create({
        model: MODEL,
        max_tokens: 4096,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
              { type: 'text', text: JSON_RETRY_PROMPT },
            ],
          },
        ],
      });
      const retryText = retryResponse.choices[0]?.message?.content ?? '';
      parsed = JSON.parse(this._extractJson(retryText));
    }

    const validation = safeValidateCutList(parsed);
    if (!validation.success) {
      throw new Error(`Schema validation failed: ${validation.error}`);
    }
    return validation.data;
  }

  private _extractJson(text: string): string {
    const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) return fenceMatch[1].trim();

    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      return text.slice(start, end + 1);
    }

    return text.trim();
  }
}
