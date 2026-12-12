import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

function inputCollapse(
  label: string,
  target: Pick<PluginManifest, 'id' | 'matches' | 'engine'>,
): PluginManifest {
  return {
    ...target,
    name: `${label} · Input Collapse`,
    version: '1.0.0',
    description: `Collapse ${label}'s empty input box into a slim bar when you leave it, for more reading space.`,
    i18n: {
      zh: {
        name: `${label} · 输入框折叠`,
        description: `离开 ${label} 的空输入框时把它收成一条细栏，腾出阅读空间。`,
        settings: { collapseWhenNotEmpty: { label: '允许折叠有内容的输入框' } },
      },
      zh_TW: {
        name: `${label} · 輸入框折疊`,
        description: `離開 ${label} 的空輸入框時把它收成一條細欄，騰出閱讀空間。`,
        settings: { collapseWhenNotEmpty: { label: '允許折疊有內容的輸入框' } },
      },
      ja: {
        name: `${label} · 入力欄の折りたたみ`,
        description: `${label} の空の入力欄からフォーカスが外れると細いバーに折りたたみ、読むスペースを広げます。`,
        settings: { collapseWhenNotEmpty: { label: '内容ありでも折りたたみを許可' } },
      },
      ko: {
        name: `${label} · 입력창 접기`,
        description: `${label}의 빈 입력창에서 벗어나면 얇은 막대로 접어 읽을 공간을 넓힙니다.`,
        settings: { collapseWhenNotEmpty: { label: '내용이 있어도 접기 허용' } },
      },
      fr: {
        name: `${label} · Repli de la zone de saisie`,
        description: `Replie la zone de saisie vide de ${label} en une fine barre quand vous la quittez, pour gagner de la place pour lire.`,
        settings: { collapseWhenNotEmpty: { label: 'Autoriser le repli avec contenu' } },
      },
      es: {
        name: `${label} · Contraer la entrada`,
        description: `Contrae el cuadro de entrada vacío de ${label} en una barra fina al salir de él, para dejar más espacio de lectura.`,
        settings: { collapseWhenNotEmpty: { label: 'Permitir contraer con contenido' } },
      },
      pt: {
        name: `${label} · Recolher a entrada`,
        description: `Recolhe a caixa de entrada vazia do ${label} numa barra fina quando você sai dela, para ganhar espaço de leitura.`,
        settings: { collapseWhenNotEmpty: { label: 'Permitir recolher com conteúdo' } },
      },
      ru: {
        name: `${label} · Сворачивание поля ввода`,
        description: `Сворачивает пустое поле ввода ${label} в узкую полосу, когда вы уходите из него, освобождая место для чтения.`,
        settings: { collapseWhenNotEmpty: { label: 'Позволить сворачивать с содержимым' } },
      },
      ar: {
        name: `${label} · طي مربع الإدخال`,
        description: `يطوي مربع الإدخال الفارغ في ${label} إلى شريط رفيع عند مغادرته، ليمنحك مساحة أكبر للقراءة.`,
        settings: { collapseWhenNotEmpty: { label: 'السماح بالطي مع وجود محتوى' } },
      },
    },
    author: 'voyager-official',
    category: 'productivity',
    license: 'GPL-3.0-or-later',
    tier: 'declarative',
    contributes: {
      settings: {
        collapseWhenNotEmpty: {
          type: 'boolean',
          label: 'Allow collapse with content',
          default: false,
          messageKeys: {
            label: 'allowCollapseWhenNotEmpty',
            hint: 'allowCollapseWhenNotEmptyHint',
          },
        },
      },
    },
  };
}

/** Gemini keeps its legacy binding. Enterprise owns a separate opt-in and setting. */
export const GEMINI_INPUT_COLLAPSE_MANIFEST = inputCollapse('Gemini', {
  id: 'voyager.gemini-input-collapse',
  matches: ['https://gemini.google.com/*'],
  engine: '>=1.2.0',
});
export const ENTERPRISE_INPUT_COLLAPSE_MANIFEST = inputCollapse(enterprise.label, {
  id: 'voyager.gemini-enterprise-input-collapse',
  matches: enterprise.matches,
  engine: '>=2.4.1',
});
