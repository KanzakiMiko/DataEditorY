import { describe, expect, test } from 'bun:test';
import type { CardDataEntry } from '$lib/types';
import { createEmptyCard } from '$lib/domain/card/draft';
import { TYPE_MAP } from '$lib/domain/card/taxonomy';
import { runCompleteCardGenerationFlow } from './completeCardGeneration';

function createCard(overrides: Partial<CardDataEntry> = {}): CardDataEntry {
  return {
    ...createEmptyCard(),
    code: 88800001,
    name: 'Generated Card',
    desc: '①：生成测试效果。',
    type: TYPE_MAP.monster,
    attack: 1800,
    defense: 1200,
    ...overrides,
  };
}

function createInput(overrides: Partial<Parameters<typeof runCompleteCardGenerationFlow>[0]> = {}) {
  const events: string[] = [];
  const generatedCard = createCard();

  const input: Parameters<typeof runCompleteCardGenerationFlow>[0] = {
    hasAiCapability: true,
    description: '生成一张可直接进游戏的测试卡。',
    activeCdbPath: 'D:/cards/test.cdb',
    activeTabId: 'tab-1',
    currentCard: createEmptyCard(),
    t: (key, options) => `${key}:${JSON.stringify(options?.values ?? {})}`,
    setIsRunning: (value) => {
      events.push(`running:${value}`);
    },
    setParseModalOpen: (value) => {
      events.push(`modal:${value}`);
    },
    setDraftCard: (card) => {
      events.push(`draft:${card.code}`);
    },
    syncSetcodesFromCard: (card) => {
      events.push(`sync:${card.code}`);
    },
    afterDraftApplied: async () => {
      events.push('afterDraft');
    },
    handleSearch: async (preserveSelection) => {
      events.push(`search:${String(preserveSelection)}`);
      return true;
    },
    refreshDraftImage: async (code, bustCache) => {
      events.push(`refresh:${code}:${String(bustCache)}`);
    },
    deps: {
      ensureAiReady: async () => {
        events.push('ensureAi');
        return true;
      },
      createAiAppContext: () => ({
        getAiConfig: async () => ({
          apiBaseUrl: 'https://example.test/v1',
          model: 'test-model',
          temperature: 0.7,
          secretKey: 'test-secret',
        }),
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
      }),
      generateCompleteCardFromDescription: async () => {
        events.push('generateCard');
        return {
          card: generatedCard,
          summary: 'generated',
          raw: '{}',
        };
      },
      getCardsByIds: async () => {
        events.push('conflicts');
        return [];
      },
      askOverwrite: async () => {
        events.push('askOverwrite');
        return true;
      },
      modifyCard: async (card) => {
        events.push(`save:${card.code}`);
        return true;
      },
      generateCardScriptFile: async ({ card }) => {
        events.push(`script:${card.code}`);
        return {
          path: `D:/cards/script/c${card.code}.lua`,
          content: '-- script',
        };
      },
      selectCard: (code) => {
        events.push(`select:${code}`);
      },
      showToast: (message, kind) => {
        events.push(`toast:${kind}:${message}`);
      },
      writeErrorLog: async ({ source }) => {
        events.push(`error:${source}`);
      },
    },
    ...overrides,
  };

  return { input, events, generatedCard };
}

describe('complete card generation flow', () => {
  test('saves the generated card and then generates its script', async () => {
    const { input, events } = createInput();

    const result = await runCompleteCardGenerationFlow(input);

    expect(result).toBe(true);
    expect(events.indexOf('save:88800001')).toBeGreaterThan(events.indexOf('generateCard'));
    expect(events.indexOf('script:88800001')).toBeGreaterThan(events.indexOf('save:88800001'));
    expect(events).toContain('select:88800001');
    expect(events).toContain('search:true');
    expect(events).toContain('refresh:88800001:true');
    expect(events).toContain('modal:false');
    expect(events).toContain('running:true');
    expect(events.at(-1)).toBe('running:false');
    expect(events.some((event) => event.startsWith('toast:success:editor.ai_generate_success'))).toBe(true);
  });

  test('does not save or generate a script when overwrite is declined', async () => {
    const existingCard = createCard({ name: 'Existing Card' });
    const { input, events } = createInput();
    input.deps = {
      ...input.deps,
      getCardsByIds: async () => {
        events.push('conflicts');
        return [existingCard];
      },
      askOverwrite: async () => {
        events.push('askOverwrite');
        return false;
      },
      modifyCard: async () => {
        events.push('save');
        return true;
      },
      generateCardScriptFile: async () => {
        events.push('script');
        return { path: '', content: '' };
      },
    };

    const result = await runCompleteCardGenerationFlow(input);

    expect(result).toBe(false);
    expect(events).toContain('askOverwrite');
    expect(events).not.toContain('save');
    expect(events).not.toContain('script');
  });

  test('keeps the saved card when script generation fails', async () => {
    const { input, events } = createInput();
    input.deps = {
      ...input.deps,
      generateCardScriptFile: async ({ card }) => {
        events.push(`script:${card.code}`);
        throw new Error('script failed');
      },
    };

    const result = await runCompleteCardGenerationFlow(input);

    expect(result).toBe(true);
    expect(events).toContain('save:88800001');
    expect(events).toContain('script:88800001');
    expect(events.some((event) => event.startsWith('toast:error:editor.ai_generate_script_failed'))).toBe(true);
    expect(events).toContain('error:editor.ai.generate-script');
    expect(events.at(-1)).toBe('running:false');
  });
});
