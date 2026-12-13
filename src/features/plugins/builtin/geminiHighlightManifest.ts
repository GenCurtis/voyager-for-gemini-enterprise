import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

/**
 * Both sites offer timeline ticks. Gemini binds its existing sync preference;
 * Enterprise stores the choice in its own plugin settings.
 */
function highlights(
  label: string,
  target: Pick<PluginManifest, 'id' | 'engine' | 'matches'>,
): PluginManifest {
  return {
    ...target,
    contributes: {
      settings: {
        timelineMarkers: {
          type: 'boolean',
          label: 'Show highlights on timeline',
          default: true,
          messageKeys: {
            label: 'showHighlightTimelineMarkers',
            hint: 'showHighlightTimelineMarkersHint',
          },
        },
      },
    },
    name: `${label} · Highlights`,
    version: '1.0.0',
    description:
      'Highlight selected response text, choose a color, and remember the last color you used.',
    i18n: {
      zh: {
        name: `${label} · 高亮`,
        description: '高亮选中的回答文本、选择颜色，并记住你上次使用的颜色。',
      },
      zh_TW: {
        name: `${label} · 醒目標記`,
        description: '標記選取的回答文字、選擇顏色，並記住上次使用的顏色。',
      },
      ja: {
        name: `${label} · ハイライト`,
        description: '選択した回答テキストをハイライトし、色を選んで最後に使った色を記憶します。',
      },
      ko: {
        name: `${label} · 하이라이트`,
        description:
          '선택한 답변 텍스트를 강조하고 색상을 선택하며 마지막으로 사용한 색상을 기억합니다.',
      },
      fr: {
        name: `${label} · Surlignages`,
        description:
          'Surligne le texte sélectionné, permet de choisir une couleur et mémorise la dernière utilisée.',
      },
      es: {
        name: `${label} · Resaltados`,
        description:
          'Resalta el texto seleccionado, permite elegir un color y recuerda el último usado.',
      },
      pt: {
        name: `${label} · Destaques`,
        description:
          'Destaca o texto selecionado, permite escolher uma cor e lembra a última usada.',
      },
      ru: {
        name: `${label} · Выделения`,
        description:
          'Выделяет выбранный текст ответа, позволяет выбрать цвет и запоминает последний использованный.',
      },
      ar: {
        name: `${label} · التمييز`,
        description: 'يميز نص الإجابة المحدد ويتيح اختيار لون ويتذكر آخر لون استخدمته.',
      },
    },
    author: 'voyager-official',
    category: 'productivity',
    license: 'GPL-3.0-or-later',
    tier: 'declarative',
  };
}

export const ENTERPRISE_HIGHLIGHT_MANIFEST = highlights(enterprise.label, {
  id: 'voyager.gemini-enterprise-highlight',
  engine: '>=2.4.1',
  matches: enterprise.matches,
});

export const GEMINI_HIGHLIGHT_MANIFEST = highlights('Gemini', {
  id: 'voyager.gemini-highlight',
  engine: '>=1.2.0',
  matches: ['https://gemini.google.com/*'],
});
