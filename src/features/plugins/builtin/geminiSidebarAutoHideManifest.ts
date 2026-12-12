import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

function autoHide(
  label: string,
  target: Pick<PluginManifest, 'id' | 'matches' | 'engine'>,
): PluginManifest {
  return {
    ...target,
    name: `${label} · Auto-hide sidebar`,
    version: '1.0.0',
    description: `Collapse the ${label} sidebar when the pointer leaves it, and expand it when the pointer returns.`,
    i18n: {
      zh: {
        name: `${label} · 自动隐藏侧栏`,
        description: `鼠标离开 ${label} 侧栏时自动收起，移回时展开。`,
      },
      zh_TW: {
        name: `${label} · 自動隱藏側欄`,
        description: `滑鼠離開 ${label} 側欄時自動收合，移回時展開。`,
      },
      ja: {
        name: `${label} · サイドバーを自動的に隠す`,
        description: `ポインターが ${label} のサイドバーから離れると折りたたみ、戻ると展開します。`,
      },
      ko: {
        name: `${label} · 사이드바 자동 숨김`,
        description: `포인터가 ${label} 사이드바를 벗어나면 접고, 다시 올리면 펼칩니다.`,
      },
      fr: {
        name: `${label} · Masquer automatiquement la barre latérale`,
        description: `Replie la barre latérale de ${label} quand le pointeur la quitte et la déplie à son retour.`,
      },
      es: {
        name: `${label} · Ocultar automáticamente la barra lateral`,
        description: `Contrae la barra lateral de ${label} al retirar el puntero y la expande al volver a colocarlo encima.`,
      },
      pt: {
        name: `${label} · Ocultar automaticamente a barra lateral`,
        description: `Recolhe a barra lateral do ${label} quando o ponteiro sai e a expande quando ele volta.`,
      },
      ru: {
        name: `${label} · Автоматически скрывать боковую панель`,
        description: `Сворачивает боковую панель ${label}, когда указатель покидает её, и разворачивает при наведении.`,
      },
      ar: {
        name: `${label} · إخفاء الشريط الجانبي تلقائيًا`,
        description: `يطوي الشريط الجانبي في ${label} عند ابتعاد المؤشر عنه ويوسّعه عند عودته.`,
      },
    },
    author: 'voyager-official',
    category: 'readability',
    license: 'GPL-3.0-or-later',
    tier: 'declarative',
    contributes: {},
  };
}

/** Gemini retains its legacy sync switch. Enterprise is separately opt-in. */
export const GEMINI_SIDEBAR_AUTO_HIDE_MANIFEST = autoHide('Gemini', {
  id: 'voyager.gemini-sidebar-auto-hide',
  matches: ['https://gemini.google.com/*'],
  engine: '>=1.2.0',
});
export const ENTERPRISE_SIDEBAR_AUTO_HIDE_MANIFEST = autoHide(enterprise.label, {
  id: 'voyager.gemini-enterprise-sidebar-auto-hide',
  matches: enterprise.matches,
  engine: '>=2.4.1',
});
