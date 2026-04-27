import { afterEach, describe, expect, test } from 'bun:test';
import type { CardDataEntry } from '$lib/types';
import { createEmptyCard } from '$lib/domain/card/draft';
import { ATTRIBUTE_MAP, RACE_MAP, SUBTYPE_MAP, TYPE_MAP } from '$lib/domain/card/taxonomy';
import {
  generateCompleteCardFromDescription,
  type AiAppContext,
} from './service';

const originalFetch = globalThis.fetch;

function createFakeContext(): AiAppContext {
  return {
    async getAiConfig() {
      return {
        apiBaseUrl: 'https://example.test/v1',
        model: 'test-model',
        temperature: 0.7,
        secretKey: 'test-secret',
      };
    },
    listOpenDatabases: () => [],
    getActiveDatabaseId: () => null,
    getCardByIdInTab: async () => undefined,
    getCardsByIdsInTab: async () => [],
    queryCardsRaw: async () => [],
    getSelectedCardsInActiveTab: () => [],
    getVisibleCardsInActiveTab: () => [],
    modifyCardsWithSnapshotInTab: async () => false,
    deleteCardsWithSnapshotInTab: async () => false,
    readCardScript: async () => ({ exists: false, path: null, content: null }),
  };
}

function createMockResponse(content: string) {
  return new Response(JSON.stringify({
    choices: [{
      message: {
        role: 'assistant',
        content,
      },
    }],
  }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('complete card generation', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('generates one normalized playable card draft from a short description', async () => {
    let requestBody: Record<string, unknown> | null = null;
    globalThis.fetch = (async (_url, init) => {
      requestBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return createMockResponse(JSON.stringify({
        card: {
          code: 77700001,
          alias: 0,
          name: '星辉试作龙',
          desc: '这个卡名的①②的效果1回合各能使用1次。\n①：这张卡召唤·特殊召唤的场合才能发动。从卡组把1张「星辉」魔法卡加入手卡。\n②：把墓地的这张卡除外才能发动。选场上1张卡破坏。',
          ot: 'custom',
          mainType: 'monster',
          subtypes: ['synchro', 'effect'],
          attribute: 'light',
          race: 'dragon',
          level: 8,
          attack: 2500,
          defense: 2000,
          setcodes: ['0x1234'],
          strings: [
            '从卡组把1张「星辉」魔法卡加入手卡',
            '选场上1张卡破坏',
          ],
        },
        summary: '生成了星辉主题的8星同调效果怪兽。',
      }));
    }) as typeof fetch;

    const result = await generateCompleteCardFromDescription(
      '做一张星辉主题的8星同调龙，可以检索并在墓地破坏卡。',
      createEmptyCard(),
      createFakeContext(),
    );

    const card: CardDataEntry = result.card;
    expect(card.code).toBe(77700001);
    expect(card.name).toBe('星辉试作龙');
    expect(card.type & TYPE_MAP.monster).toBeTruthy();
    expect(card.type & SUBTYPE_MAP.synchro).toBeTruthy();
    expect(card.type & SUBTYPE_MAP.effect).toBeTruthy();
    expect(card.attribute).toBe(ATTRIBUTE_MAP.light);
    expect(card.race).toBe(RACE_MAP.dragon);
    expect(card.level).toBe(8);
    expect(card.attack).toBe(2500);
    expect(card.defense).toBe(2000);
    expect(card.setcode[0]).toBe(0x1234);
    expect(card.strings[0]).toContain('卡组');
    expect(result.summary).toContain('星辉');

    const body = requestBody as unknown as Record<string, unknown>;
    const messages = body.messages as Array<{ role: string; content: string }>;
    expect(messages.some((message) => message.content.includes('生成一张完整且可游玩的自定义卡'))).toBe(true);
    expect(body.tools).toBeUndefined();
  });
});
