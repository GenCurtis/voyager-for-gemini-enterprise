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

export const ENTERPRISE_CONTEXT_SYNC_MANIFEST = enterpriseTool('context-sync', {
  en: [
    'Context sync',
    'Click Sync to IDE to send this entire conversation as text to CoBridge on this computer. Attachments and session identifiers are excluded.',
  ],
  zh: [
    '上下文同步',
    '点击同步到 IDE 时，将当前对话的全部文本发送到本机 CoBridge，不附带附件和会话标识。',
  ],
  zh_TW: [
    '上下文同步',
    '點選同步到 IDE 時，會將當前對話的全部文字傳送至本機 CoBridge，不含附件和對話識別碼。',
  ],
  ja: [
    'コンテキスト同期',
    'IDE と同期を押すと、この会話の全文を端末の CoBridge に送信します。添付ファイルとセッション ID は除きます。',
  ],
  ko: [
    '컨텍스트 동기화',
    'IDE 동기화를 누르면 이 대화의 전체 텍스트가 로컬 CoBridge로 전송됩니다. 첨부 파일과 세션 ID는 제외됩니다.',
  ],
  fr: [
    'Synchronisation du contexte',
    'Le bouton de synchronisation envoie toute la conversation en texte à CoBridge sur cet ordinateur, sans les pièces jointes ni les identifiants de session.',
  ],
  es: [
    'Sincronizar contexto',
    'Al sincronizar con el IDE se envía la conversación completa como texto a CoBridge en este equipo, sin adjuntos ni identificadores de sesión.',
  ],
  pt: [
    'Sincronizar contexto',
    'Ao sincronizar com o IDE, o texto completo da conversa é enviado ao CoBridge neste computador, sem anexos nem IDs de sessão.',
  ],
  ru: [
    'Синхронизация контекста',
    'При синхронизации с IDE весь текст чата передаётся в локальный CoBridge без вложений и идентификаторов сеанса.',
  ],
  ar: [
    'مزامنة السياق',
    'عند المزامنة مع بيئة التطوير يُرسل نص المحادثة بالكامل إلى CoBridge على هذا الجهاز دون المرفقات أو معرّفات الجلسة.',
  ],
});
