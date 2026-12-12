import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

// Only the Chromium builds register the Enterprise MAIN-world scroll hooks.
const target = import.meta.env?.VOYAGER_BUILD_TARGET;
export const supportsEnterprisePreventAutoScroll = target !== 'firefox' && target !== 'safari';

export const ENTERPRISE_PREVENT_AUTO_SCROLL_MANIFEST: PluginManifest = {
  id: 'voyager.gemini-enterprise-prevent-auto-scroll',
  name: 'Gemini Enterprise · Prevent auto-scroll to bottom',
  description:
    'Keep your place while reading older messages. Opening a chat or jumping to the latest reply still works.',
  i18n: {
    zh: {
      name: 'Gemini Enterprise · 防自动跳转',
      description: '阅读较早的消息时保持当前位置。打开对话或主动跳到最新回答时仍可正常滚动。',
    },
    zh_TW: {
      name: 'Gemini Enterprise · 防自動跳轉',
      description: '閱讀較早的訊息時保持目前位置。開啟對話或主動跳到最新回覆時仍可正常捲動。',
    },
    ja: {
      name: 'Gemini Enterprise · 自動スクロール防止',
      description:
        '過去のメッセージを読む間、位置を維持します。チャットを開いたり、最新の回答に移動したりできます。',
    },
    ko: {
      name: 'Gemini Enterprise · 자동 스크롤 방지',
      description:
        '이전 메시지를 읽는 동안 현재 위치를 유지합니다. 채팅을 열거나 최신 답변으로 이동할 수 있습니다.',
    },
    fr: {
      name: 'Gemini Enterprise · Bloquer le défilement automatique',
      description:
        'Gardez votre position en lisant les anciens messages. Vous pouvez toujours ouvrir une conversation ou aller à la dernière réponse.',
    },
    es: {
      name: 'Gemini Enterprise · Evitar el desplazamiento automático',
      description:
        'Conserva tu posición al leer mensajes anteriores. Puedes abrir un chat o ir a la última respuesta.',
    },
    pt: {
      name: 'Gemini Enterprise · Impedir a rolagem automática',
      description:
        'Mantenha sua posição ao ler mensagens anteriores. Você ainda pode abrir uma conversa ou ir até a última resposta.',
    },
    ru: {
      name: 'Gemini Enterprise · Отключить автопрокрутку',
      description:
        'Сохраняет позицию при чтении предыдущих сообщений. Можно открыть чат или перейти к последнему ответу.',
    },
    ar: {
      name: 'Gemini Enterprise · منع التمرير التلقائي',
      description:
        'حافظ على موضعك أثناء قراءة الرسائل السابقة. يمكنك فتح محادثة أو الانتقال إلى أحدث رد.',
    },
  },
  version: '1.0.0',
  author: 'voyager-official',
  category: 'productivity',
  license: 'GPL-3.0-or-later',
  engine: '>=2.4.1',
  tier: 'declarative',
  matches: enterprise.matches,
  contributes: {},
};
