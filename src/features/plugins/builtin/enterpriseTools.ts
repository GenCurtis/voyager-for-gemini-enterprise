import type { AppLanguage } from '@/utils/language';

import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

/** These native tools are independent opt-ins and do not inherit consumer preferences. */
function enterpriseTool(
  suffix: string,
  translations: Record<AppLanguage, [string, string]>,
): PluginManifest {
  const localized = ([label, description]: [string, string]) => ({
    name: enterprise.label + ' · ' + label,
    description,
  });
  const { en, ...others } = translations;
  return {
    id: 'voyager.' + enterprise.id + '-' + suffix,
    ...localized(en),
    version: '1.0.0',
    i18n: Object.fromEntries(
      Object.entries(others).map(([locale, copy]) => [locale, localized(copy)]),
    ),
    author: 'voyager-official',
    category: 'productivity',
    license: 'GPL-3.0-or-later',
    engine: '>=2.4.1',
    tier: 'declarative',
    matches: enterprise.matches,
    contributes: {},
  };
}

export const ENTERPRISE_FORK_MANIFEST = enterpriseTool('fork', {
  en: [
    'Fork',
    'Copy the text up to and including this question to a new chat draft or download it as Markdown. Nothing is sent automatically.',
  ],
  zh: ['对话分支', '将截至本次提问的对话文本放入新对话草稿，或下载为 Markdown。不会自动发送。'],
  zh_TW: ['對話分支', '將截至本次提問的對話文字放入新對話草稿，或下載為 Markdown。不會自動傳送。'],
  ja: [
    '会話の分岐',
    'この質問までのテキストを新しいチャットの下書きにコピーするか、Markdown でダウンロードします。自動送信はしません。',
  ],
  ko: [
    '대화 분기',
    '이 질문까지의 대화 텍스트를 새 채팅 초안에 복사하거나 Markdown으로 다운로드합니다. 자동 전송하지 않습니다.',
  ],
  fr: [
    'Bifurcation',
    'Copiez le texte jusqu’à cette question incluse dans un nouveau brouillon ou téléchargez-le en Markdown. Aucun envoi automatique.',
  ],
  es: [
    'Bifurcar',
    'Copia el texto hasta esta pregunta incluida en un chat nuevo o descárgalo en Markdown. No se envía automáticamente.',
  ],
  pt: [
    'Ramificar',
    'Copie o texto até esta pergunta inclusive para um rascunho em outra conversa ou baixe em Markdown. Nada é enviado automaticamente.',
  ],
  ru: [
    'Ветка диалога',
    'Скопируйте текст до этого вопроса включительно в черновик нового чата или скачайте Markdown. Автоматической отправки нет.',
  ],
  ar: [
    'تفريع المحادثة',
    'انسخ النص حتى هذا السؤال ضمنًا إلى مسودة محادثة جديدة أو نزّله بصيغة Markdown. لا يتم الإرسال تلقائيًا.',
  ],
});
