import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

export const ENTERPRISE_MARKDOWN_FIX_MANIFEST: PluginManifest = {
  id: 'voyager.gemini-enterprise-markdown-fix',
  name: 'Gemini Enterprise · Markdown rendering fix',
  description:
    'Show bold text when punctuation leaves double asterisks visible in a finished reply. Copy and export keep the original text.',
  version: '1.0.0',
  i18n: {
    zh: {
      name: 'Gemini Enterprise · Markdown 渲染修复',
      description: '修复已完成回答中因标点相邻而显示双星号的粗体。复制和导出时保留原文。',
    },
    zh_TW: {
      name: 'Gemini Enterprise · Markdown 算繪修復',
      description: '修正已完成回覆中因相鄰標點而顯示雙星號的粗體。複製及匯出時保留原文。',
    },
    ja: {
      name: 'Gemini Enterprise · Markdown 表示の修正',
      description:
        '完了した回答で句読点の影響でアスタリスクが二つ残る箇所を太字にします。コピーとエクスポートでは原文を維持します。',
    },
    ko: {
      name: 'Gemini Enterprise · Markdown 렌더링 수정',
      description:
        '완료된 답변에서 문장 부호 때문에 별표 두 개가 보이는 부분을 굵게 표시합니다. 복사와 내보내기에는 원문이 유지됩니다.',
    },
    fr: {
      name: 'Gemini Enterprise · Correction du rendu Markdown',
      description:
        'Rétablit le gras quand la ponctuation laisse apparaître des doubles astérisques dans une réponse terminée. La copie et l’export conservent le texte original.',
    },
    es: {
      name: 'Gemini Enterprise · Corrección del formato Markdown',
      description:
        'Restaura la negrita cuando la puntuación deja visibles los asteriscos dobles en una respuesta terminada. Al copiar o exportar se conserva el texto original.',
    },
    pt: {
      name: 'Gemini Enterprise · Correção da renderização Markdown',
      description:
        'Restaura o negrito quando a pontuação deixa asteriscos duplos visíveis em uma resposta concluída. A cópia e a exportação mantêm o texto original.',
    },
    ru: {
      name: 'Gemini Enterprise · Исправление отображения Markdown',
      description:
        'Возвращает полужирное начертание, когда из-за пунктуации в готовом ответе видны двойные звёздочки. При копировании и экспорте сохраняется исходный текст.',
    },
    ar: {
      name: 'Gemini Enterprise · إصلاح عرض Markdown',
      description:
        'يعرض النص بخط عريض عندما تتسبب علامات الترقيم في ظهور نجمتين في رد مكتمل. يبقى النص الأصلي عند النسخ والتصدير.',
    },
  },
  author: 'voyager-official',
  category: 'readability',
  license: 'GPL-3.0-or-later',
  engine: '>=2.4.1',
  tier: 'declarative',
  matches: enterprise.matches,
  contributes: {},
};
