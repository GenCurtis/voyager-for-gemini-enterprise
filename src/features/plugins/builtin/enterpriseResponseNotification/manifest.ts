import enterprise from '../../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../../types';

export const ENTERPRISE_RESPONSE_NOTIFICATION_PLUGIN_ID =
  'voyager.gemini-enterprise-response-notification';

// Safari uses a native notification bridge with different permission and URL contracts.
export const supportsEnterpriseNotifications = import.meta.env?.VOYAGER_BUILD_TARGET !== 'safari';

export const ENTERPRISE_RESPONSE_NOTIFICATION_MANIFEST: PluginManifest = {
  id: ENTERPRISE_RESPONSE_NOTIFICATION_PLUGIN_ID,
  name: 'Gemini Enterprise · Response completion notifications',
  description:
    'Get a private notification when a reply finishes in an existing chat while you are away. Titles and message text stay out of notifications.',
  version: '1.0.0',
  i18n: {
    zh: {
      name: 'Gemini Enterprise · 回答完成通知',
      description:
        '切到其他标签页或应用时，已有对话的新回答完成后发送系统通知。通知隐藏对话标题和消息内容。',
    },
    zh_TW: {
      name: 'Gemini Enterprise · 回答完成通知',
      description:
        '切到其他分頁或應用程式時，已有對話的新回答完成後傳送系統通知。通知隱藏對話標題和訊息內容。',
    },
    ja: {
      name: 'Gemini Enterprise · 回答完了通知',
      description:
        '別のタブやアプリを使用中に、既存のチャットで回答が完了すると通知します。タイトルと本文は表示しません。',
    },
    ko: {
      name: 'Gemini Enterprise · 응답 완료 알림',
      description:
        '다른 탭이나 앱을 쓰는 동안 기존 채팅의 답변이 완료되면 제목과 내용을 숨긴 채 알립니다.',
    },
    fr: {
      name: 'Gemini Enterprise · Notification de fin de réponse',
      description:
        'Dans un autre onglet ou une autre application, recevez une alerte de fin de réponse pour les conversations existantes, sans titre ni contenu.',
    },
    es: {
      name: 'Gemini Enterprise · Aviso de respuesta completada',
      description:
        'Recibe un aviso sin título ni contenido cuando termine una respuesta en un chat existente mientras usas otra pestaña o aplicación.',
    },
    pt: {
      name: 'Gemini Enterprise · Aviso de resposta concluída',
      description:
        'Receba um aviso sem título nem conteúdo quando uma resposta terminar em um chat existente enquanto usa outra aba ou aplicativo.',
    },
    ru: {
      name: 'Gemini Enterprise · Уведомления о готовом ответе',
      description:
        'Когда вы в другой вкладке или приложении, получайте уведомления о готовых ответах в существующих чатах без заголовка и текста переписки.',
    },
    ar: {
      name: 'Gemini Enterprise · إشعارات اكتمال الرد',
      description:
        'تلقَّ تنبيهًا عند اكتمال الرد في محادثة حالية أثناء استخدام تبويب أو تطبيق آخر، مع إخفاء العنوان ونص الرسائل.',
    },
  },
  author: 'voyager-official',
  category: 'productivity',
  license: 'GPL-3.0-or-later',
  engine: '>=2.4.1',
  tier: 'declarative',
  matches: enterprise.matches,
  contributes: {},
};
