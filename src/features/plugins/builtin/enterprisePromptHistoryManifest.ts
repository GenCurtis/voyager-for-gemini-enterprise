import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

/** Opt-in local history, independent of the Gemini account switch. */
export const ENTERPRISE_PROMPT_HISTORY_MANIFEST: PluginManifest = {
  id: 'voyager.gemini-enterprise-prompt-history',
  name: 'Gemini Enterprise · Prompt History',
  version: '1.0.0',
  description:
    'Save prompts locally when you press Send, separately for each account path, region and organization. Copy them or append them to a draft.',
  i18n: {
    zh: {
      name: 'Gemini Enterprise · 输入历史',
      description: '发送时按账号路径、区域和组织分别在本机保存提示词，可再次复制或追加到草稿。',
    },
    zh_TW: {
      name: 'Gemini Enterprise · 輸入歷史',
      description: '傳送時依帳號路徑、區域和機構分別在本機儲存提示詞，可再次複製或附加到草稿。',
    },
    ja: {
      name: 'Gemini Enterprise · 入力履歴',
      description:
        '送信時にアカウントのパス、地域、組織ごとにプロンプトを端末に保存します。コピーして再利用したり、下書きに追記したりできます。',
    },
    ko: {
      name: 'Gemini Enterprise · 입력 기록',
      description:
        '전송 시 계정 경로, 지역, 조직별로 프롬프트를 기기에 저장합니다. 복사하거나 초안에 추가할 수 있습니다.',
    },
    fr: {
      name: 'Gemini Enterprise · Historique des prompts',
      description:
        'Enregistre les prompts sur cet appareil à l’envoi, par chemin de compte, région et organisation. Copiez-les ou ajoutez-les à un brouillon.',
    },
    es: {
      name: 'Gemini Enterprise · Historial de prompts',
      description:
        'Guarda los prompts localmente al enviarlos, por ruta de cuenta, región y organización. Cópialos o añádelos a un borrador.',
    },
    pt: {
      name: 'Gemini Enterprise · Histórico de prompts',
      description:
        'Salva os prompts localmente no envio, por caminho da conta, região e organização. Copie ou adicione ao fim de um rascunho.',
    },
    ru: {
      name: 'Gemini Enterprise · История запросов',
      description:
        'Сохраняет запросы на устройстве при отправке отдельно для каждого пути аккаунта, региона и организации. Их можно скопировать или добавить в конец черновика.',
    },
    ar: {
      name: 'Gemini Enterprise · سجل الطلبات',
      description:
        'يحفظ الطلبات محليًا عند الإرسال لكل مسار حساب ومنطقة ومؤسسة على حدة. يمكنك نسخها أو إضافتها إلى نهاية المسودة.',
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
