import type { CardDataEntry } from '$lib/types';
import type { AiAppContext } from '$lib/utils/ai';
import { cloneEditableCard, toPersistableCard } from '$lib/domain/card/draft';

type Translate = (key: string, options?: Record<string, unknown>) => string;

type CompleteCardGenerationResult = {
  card: CardDataEntry;
  summary: string;
  raw: string;
};

type ToastKind = 'success' | 'error' | 'info';

export type CompleteCardGenerationFlowDependencies = {
  ensureAiReady: () => Promise<boolean>;
  generateCompleteCardFromDescription: (
    description: string,
    currentCard: CardDataEntry,
    context: AiAppContext,
  ) => Promise<CompleteCardGenerationResult>;
  createAiAppContext: () => AiAppContext;
  getCardsByIds: (cardIds: number[]) => Promise<CardDataEntry[]>;
  askOverwrite: (message: string, options?: { title?: string; kind?: 'info' | 'warning' | 'error' }) => Promise<boolean>;
  modifyCard: (card: CardDataEntry) => Promise<boolean>;
  generateCardScriptFile: (input: {
    cdbPath: string;
    sourceTabId: string | null;
    card: CardDataEntry;
  }) => Promise<{ path: string; content: string }>;
  selectCard: (code: number) => void;
  showToast: (message: string, type?: ToastKind) => void;
  writeErrorLog: (input: {
    source: string;
    error: unknown;
    extra?: Record<string, unknown>;
  }) => Promise<unknown>;
};

export async function runCompleteCardGenerationFlow(input: {
  hasAiCapability: boolean;
  description: string;
  activeCdbPath: string | null;
  activeTabId: string | null;
  currentCard: CardDataEntry;
  t: Translate;
  setIsRunning: (value: boolean) => void;
  setParseModalOpen: (value: boolean) => void;
  setDraftCard: (card: CardDataEntry) => void;
  syncSetcodesFromCard: (card: CardDataEntry) => void;
  afterDraftApplied: () => Promise<void>;
  handleSearch: (preserveSelection?: boolean) => Promise<boolean>;
  refreshDraftImage: (code: number, bustCache?: boolean) => Promise<void>;
  deps: CompleteCardGenerationFlowDependencies;
}) {
  if (!input.hasAiCapability) {
    return false;
  }

  const description = input.description.trim();
  if (!description) {
    input.deps.showToast(input.t('editor.ai_generate_empty'), 'info');
    return false;
  }

  if (!input.activeCdbPath) {
    input.deps.showToast(input.t('editor.ai_generate_missing_db'), 'error');
    return false;
  }

  if (!(await input.deps.ensureAiReady())) {
    return false;
  }

  try {
    input.setIsRunning(true);
    const generated = await input.deps.generateCompleteCardFromDescription(
      description,
      input.currentCard,
      input.deps.createAiAppContext(),
    );
    const generatedCard = cloneEditableCard(generated.card);
    const targetCode = Number(generatedCard.code ?? 0);
    if (!Number.isInteger(targetCode) || targetCode <= 0) {
      input.deps.showToast(input.t('editor.code_required'), 'error');
      return false;
    }

    const conflicts = await input.deps.getCardsByIds([targetCode]);
    if (conflicts.length > 0) {
      const shouldOverwrite = await input.deps.askOverwrite(
        input.t('editor.ai_generate_overwrite_confirm', {
          values: { code: String(targetCode), count: String(conflicts.length) },
        }),
        {
          title: input.t('editor.ai_generate_overwrite_title'),
          kind: 'warning',
        },
      );
      if (!shouldOverwrite) {
        return false;
      }
    }

    const persistableCard = toPersistableCard(generatedCard);
    const saved = await input.deps.modifyCard(persistableCard);
    if (!saved) {
      input.deps.showToast(input.t('editor.save_failed'), 'error');
      return false;
    }

    input.setDraftCard(generatedCard);
    input.syncSetcodesFromCard(generatedCard);
    await input.afterDraftApplied();
    input.deps.selectCard(targetCode);
    await input.handleSearch(true);
    await input.refreshDraftImage(targetCode, true);

    try {
      await input.deps.generateCardScriptFile({
        cdbPath: input.activeCdbPath,
        sourceTabId: input.activeTabId,
        card: persistableCard,
      });
      input.deps.showToast(
        input.t('editor.ai_generate_success', { values: { code: String(targetCode) } }),
        'success',
      );
    } catch (error) {
      await input.deps.writeErrorLog({
        source: 'editor.ai.generate-script',
        error,
        extra: {
          cdbPath: input.activeCdbPath,
          cardCode: targetCode,
          cardName: generatedCard.name ?? '',
        },
      });
      input.deps.showToast(
        input.t('editor.ai_generate_script_failed', { values: { code: String(targetCode) } }),
        'error',
      );
    }

    input.setParseModalOpen(false);
    return true;
  } catch (error) {
    await input.deps.writeErrorLog({
      source: 'editor.ai.generate-complete-card',
      error,
      extra: {
        cdbPath: input.activeCdbPath ?? '',
        descriptionPreview: description.slice(0, 500),
      },
    });
    input.deps.showToast(input.t('editor.ai_generate_failed'), 'error');
    return false;
  } finally {
    input.setIsRunning(false);
  }
}
