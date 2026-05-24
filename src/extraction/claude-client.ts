import Anthropic from '@anthropic-ai/sdk';
import type { ImageBlockParam } from '@anthropic-ai/sdk/resources/messages.js';
import { withRetry } from '../utils/retry.js';
import { logger } from '../utils/logger.js';
import { SYSTEM_PROMPT, JSON_RETRY_PROMPT, buildUserMessage, buildPageInfo } from './prompt-builder.js';
import { safeValidateCutList } from './response-validator.js';
import type { CutList } from '../types/cutlist.js';

const MODEL = 'claude-sonnet-4-20250514';

export class ClaudeClient {
  private client: Anthropic;

  constructor() {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY environment variable is required');
    this.client = new Anthropic({ apiKey });
  }

  async extractFromImage(
    imageBase64: string,
    mediaType: 'image/png' | 'image/jpeg' | 'image/webp',
    pageNumber: number,
    totalPages: number
  ): Promise<CutList> {
    const pageInfo = buildPageInfo(pageNumber, totalPages);
    const userMessage = buildUserMessage(pageInfo);

    const imageBlock: ImageBlockParam = {
      type: 'image',
      source: {
        type: 'base64',
        media_type: mediaType,
        data: imageBase64,
      },
    };

    return withRetry(
      async () => this._callWithJsonRetry(imageBlock, userMessage),
      { maxAttempts: 3, baseDelayMs: 2000 }
    );
  }

  private async _callWithJsonRetry(
    imageBlock: ImageBlockParam,
    userMessage: string
  ): Promise<CutList> {
    const response = await this.client.messages.create({
      model: MODEL,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: [imageBlock, { type: 'text', text: userMessage }],
        },
      ],
    });

    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('');

    logger.debug({ responseText: text.slice(0, 200) }, 'Raw Claude response');

    let parsed: unknown;
    try {
      parsed = JSON.parse(this._extractJson(text));
    } catch {
      // Retry once with explicit JSON instruction
      logger.warn('JSON parse failed, retrying with explicit JSON prompt');
      const retryResponse = await this.client.messages.create({
        model: MODEL,
        max_tokens: 4096,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: [imageBlock, { type: 'text', text: JSON_RETRY_PROMPT }],
          },
        ],
      });
      const retryText = retryResponse.content
        .filter((b) => b.type === 'text')
        .map((b) => (b as { type: 'text'; text: string }).text)
        .join('');
      parsed = JSON.parse(this._extractJson(retryText));
    }

    const validation = safeValidateCutList(parsed);
    if (!validation.success) {
      throw new Error(`Schema validation failed: ${validation.error}`);
    }
    return validation.data;
  }

  private _extractJson(text: string): string {
    // Strip markdown code fences if present
    const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) return fenceMatch[1].trim();

    // Find first { to last }
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      return text.slice(start, end + 1);
    }

    return text.trim();
  }
}
