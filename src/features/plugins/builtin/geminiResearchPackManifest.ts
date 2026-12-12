import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

// Both packaged plugins share their action labels. Only Gemini binds to the legacy switch.
function researchPack(
  label: string,
  target: Pick<PluginManifest, 'id' | 'engine' | 'matches'>,
): PluginManifest {
  return {
    ...target,
    name: `${label} · Research Pack`,
    version: '1.0.0',
    description: `Adds a pack button to ${label} answers. Collect answers and their sources into one Markdown pack, then copy, download or insert it into another chat.`,
    i18n: {
      zh: {
        name: `${label} · 研究资料包`,
        description: `在 ${label} 回答下添加资料包按钮。把多条回答及其来源汇总成一份 Markdown，再复制、下载或插入到另一个对话。`,
      },
      zh_TW: {
        name: `${label} · 研究資料包`,
        description: `在 ${label} 回答下新增資料包按鈕。把多則回答及其來源彙整成一份 Markdown，再複製、下載或插入到另一個對話。`,
      },
      ja: {
        name: `${label} · リサーチパック`,
        description: `${label} の回答にパックボタンを追加します。回答と出典を 1 つの Markdown にまとめ、コピー・ダウンロード・別のチャットへの挿入ができます。`,
      },
      ko: {
        name: `${label} · 리서치 팩`,
        description: `${label} 답변에 팩 버튼을 추가합니다. 답변과 출처를 하나의 Markdown 팩으로 모아 복사, 다운로드하거나 다른 채팅에 삽입하세요.`,
      },
      fr: {
        name: `${label} · Dossier de recherche`,
        description: `Ajoute un bouton aux réponses de ${label}. Rassemblez réponses et sources dans un seul Markdown à copier, télécharger ou insérer dans une autre conversation.`,
      },
      es: {
        name: `${label} · Paquete de investigación`,
        description: `Añade un botón a las respuestas de ${label}. Reúne respuestas y fuentes en un solo Markdown para copiarlo, descargarlo o insertarlo en otro chat.`,
      },
      pt: {
        name: `${label} · Pacote de pesquisa`,
        description: `Adiciona um botão às respostas do ${label}. Reúna respostas e fontes em um único Markdown para copiar, baixar ou inserir em outro chat.`,
      },
      ru: {
        name: `${label} · Исследовательский пакет`,
        description: `Добавляет кнопку к ответам ${label}. Соберите ответы и их источники в один Markdown, чтобы скопировать, скачать или вставить его в другой чат.`,
      },
      ar: {
        name: `${label} · حزمة البحث`,
        description: `يضيف زرًا إلى إجابات ${label}. اجمع الإجابات ومصادرها في ملف Markdown واحد لنسخه أو تنزيله أو إدراجه في محادثة أخرى.`,
      },
    },
    author: 'voyager-official',
    category: 'productivity',
    license: 'GPL-3.0-or-later',

    tier: 'declarative',

    contributes: {},
  };
}
export const GEMINI_RESEARCH_PACK_MANIFEST = researchPack('Gemini', {
  id: 'voyager.gemini-research-pack',
  engine: '>=1.2.0',
  matches: ['https://gemini.google.com/*'],
});
export const ENTERPRISE_RESEARCH_PACK_MANIFEST = researchPack(enterprise.label, {
  id: 'voyager.gemini-enterprise-research-pack',
  engine: '>=2.4.1',
  matches: enterprise.matches,
});
