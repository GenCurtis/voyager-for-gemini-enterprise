import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

function fullHide(
  label: string,
  target: Pick<PluginManifest, 'id' | 'matches' | 'engine'>,
): PluginManifest {
  return {
    ...target,
    name: `${label} · Fully hide sidebar`,
    version: '1.0.0',
    description: `Completely hide the collapsed ${label} sidebar. With auto-hide also on, hover over the edge of the page to reveal it.`,
    i18n: {
      zh: {
        name: `${label} · 完全隐藏侧栏`,
        description: `完全隐藏 ${label} 收起后的侧栏。同时开启自动隐藏后，将鼠标移到页面边缘即可展开。`,
      },
      zh_TW: {
        name: `${label} · 完全隱藏側欄`,
        description: `完全隱藏 ${label} 收合後的側欄。同時開啟自動隱藏後，將滑鼠移到頁面邊緣即可展開。`,
      },
      ja: {
        name: `${label} · サイドバーを完全に隠す`,
        description: `折りたたんだ${label}のサイドバーを完全に隠します。自動非表示もオンにすると、ページの端にポインターを合わせて表示できます。`,
      },
      ko: {
        name: `${label} · 사이드바 완전히 숨김`,
        description: `접힌 ${label} 사이드바를 완전히 숨깁니다. 자동 숨김도 켜면 페이지 가장자리에 포인터를 올려 펼칠 수 있습니다.`,
      },
      fr: {
        name: `${label} · Masquer complètement la barre latérale`,
        description: `Masque complètement la barre latérale repliée de ${label}. Si le masquage automatique est aussi activé, survolez le bord de la page pour la faire apparaître.`,
      },
      es: {
        name: `${label} · Ocultar por completo la barra lateral`,
        description: `Oculta por completo la barra lateral contraída de ${label}. Si también activas la ocultación automática, pasa el puntero por el borde de la página para mostrarla.`,
      },
      pt: {
        name: `${label} · Ocultar completamente a barra lateral`,
        description: `Oculta completamente a barra lateral recolhida do ${label}. Com a ocultação automática também ativada, passe o ponteiro sobre a borda da página para exibi-la.`,
      },
      ru: {
        name: `${label} · Полностью скрывать боковую панель`,
        description: `Полностью скрывает свёрнутую боковую панель ${label}. Если также включено автоматическое скрытие, наведите указатель на край страницы, чтобы показать панель.`,
      },
      ar: {
        name: `${label} · إخفاء الشريط الجانبي بالكامل`,
        description: `يخفي الشريط الجانبي المطوي في ${label} بالكامل. عند تفعيل الإخفاء التلقائي أيضًا، مرّر المؤشر فوق حافة الصفحة لإظهاره.`,
      },
    },
    author: 'voyager-official',
    category: 'readability',
    license: 'GPL-3.0-or-later',
    tier: 'declarative',
    contributes: {},
  };
}

export const GEMINI_SIDEBAR_FULL_HIDE_MANIFEST = fullHide('Gemini', {
  id: 'voyager.gemini-sidebar-full-hide',
  matches: ['https://gemini.google.com/*'],
  engine: '>=1.2.0',
});
export const ENTERPRISE_SIDEBAR_FULL_HIDE_MANIFEST = fullHide(enterprise.label, {
  id: 'voyager.gemini-enterprise-sidebar-full-hide',
  matches: enterprise.matches,
  engine: '>=2.4.1',
});
