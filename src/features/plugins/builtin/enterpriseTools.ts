import type { AppLanguage } from '@/utils/language';

import {
  DEFAULT_GEMS_SIDEBAR_COUNT,
  MAX_GEMS_SIDEBAR_COUNT,
  MIN_GEMS_SIDEBAR_COUNT,
} from '../../../core/utils/gemsSidebarValues';
import enterprise from '../catalog/sites/gemini-enterprise/site.json';
import type { PluginManifest } from '../types';

/** These native tools are independent opt-ins and do not inherit consumer preferences. */
function enterpriseTool(
  suffix: string,
  translations:
    | Record<AppLanguage, [string, string]>
    | Record<AppLanguage, [string, string, string]>,
): PluginManifest {
  const localized = ([label, description, count]: [string, string, string?]) => ({
    name: enterprise.label + ' · ' + label,
    description,
    ...(count && { settings: { count: { label: count } } }),
  });
  const { en, ...others } = translations;
  return {
    id: 'voyager.' + enterprise.id + '-' + suffix,
    ...localized([en[0], en[1]]),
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
    contributes: en[2]
      ? {
          settings: {
            count: {
              type: 'number',
              label: en[2],
              default: DEFAULT_GEMS_SIDEBAR_COUNT,
              min: MIN_GEMS_SIDEBAR_COUNT,
              max: MAX_GEMS_SIDEBAR_COUNT,
            },
          },
        }
      : {},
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

export const ENTERPRISE_DEEP_RESEARCH_EXPORT_MANIFEST = enterpriseTool('deep-research-export', {
  en: [
    'Deep Research export',
    'Save a completed report as Markdown, JSON, an image or a PDF. Download research steps separately as Markdown.',
  ],
  zh: [
    'Deep Research 导出',
    '将完成的研究报告保存为 Markdown、JSON、图片或 PDF。可单独下载研究过程的 Markdown 文件。',
  ],
  zh_TW: [
    'Deep Research 匯出',
    '將完成的研究報告儲存為 Markdown、JSON、圖片或 PDF。可另行下載研究過程的 Markdown 檔案。',
  ],
  ja: [
    'Deep Research のエクスポート',
    '完成したレポートを Markdown、JSON、画像、PDF で保存し、調査の手順を別の Markdown ファイルにダウンロードできます。',
  ],
  ko: [
    'Deep Research 내보내기',
    '완성된 보고서를 Markdown, JSON, 이미지 또는 PDF로 저장하고 조사 단계를 별도의 Markdown 파일로 다운로드합니다.',
  ],
  fr: [
    'Export Deep Research',
    'Enregistrez le rapport terminé en Markdown, JSON, image ou PDF. Téléchargez les étapes de recherche séparément en Markdown.',
  ],
  es: [
    'Exportar Deep Research',
    'Guarda el informe final en Markdown, JSON, imagen o PDF. Descarga los pasos de investigación por separado en Markdown.',
  ],
  pt: [
    'Exportar Deep Research',
    'Salve o relatório final em Markdown, JSON, imagem ou PDF. Baixe as etapas da pesquisa separadamente em Markdown.',
  ],
  ru: [
    'Экспорт Deep Research',
    'Сохраните готовый отчёт в формате Markdown, JSON, PDF или в виде изображения. Этапы исследования можно скачать отдельно в Markdown.',
  ],
  ar: [
    'تصدير Deep Research',
    'احفظ التقرير المكتمل بصيغة Markdown أو JSON أو صورة أو PDF. يمكنك تنزيل خطوات البحث بشكل منفصل بصيغة Markdown.',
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

export const ENTERPRISE_BATCH_DELETE_MANIFEST = enterpriseTool('batch-delete', {
  en: [
    'Batch delete',
    'Select other chats in Recent. Check the titles before deleting and handle any native confirmations. The queue stops if an item does not disappear.',
  ],
  zh: [
    '批量删除',
    '可多选最近列表中当前对话以外的会话。删除前核对标题并处理站点确认。列表未移除目标时会停止。',
  ],
  zh_TW: [
    '批次刪除',
    '可多選最近列表中目前對話以外的對話。刪除前核對標題並處理網站確認。未移除目標時會停止。',
  ],
  ja: [
    '一括削除',
    '最近の他のチャットを選択します。削除前にタイトルとサイトの確認画面をご確認ください。一覧から消えない場合は停止します。',
  ],
  ko: [
    '일괄 삭제',
    '최근 목록에서 다른 채팅을 선택하세요. 삭제 전에 제목과 사이트의 확인 요청을 검토하세요. 목록에 남아 있으면 중지됩니다.',
  ],
  fr: [
    'Suppression groupée',
    'Sélectionnez d’autres discussions récentes. Vérifiez les titres et validez les demandes du site. Si la discussion reste affichée, la suppression s’arrête.',
  ],
  es: [
    'Eliminación por lotes',
    'Elige otros chats recientes. Revisa los títulos y confirma cuando lo pida el sitio. Se detiene si el chat sigue en la lista.',
  ],
  pt: [
    'Excluir em lote',
    'Selecione outras conversas recentes. Confira os títulos e confirme quando o site solicitar. A operação para se o item permanecer na lista.',
  ],
  ru: [
    'Массовое удаление',
    'Выберите другие недавние чаты. Проверьте названия и подтвердите запросы сайта. Если чат останется в списке, операция остановится.',
  ],
  ar: [
    'حذف متعدد',
    'اختر محادثات حديثة أخرى. راجع العناوين وأكّد طلبات الموقع. تتوقف العملية إذا بقيت المحادثة في القائمة.',
  ],
});

export const ENTERPRISE_GEMS_SIDEBAR_MANIFEST = enterpriseTool('gems-sidebar', {
  en: [
    'Recent agents',
    'Show recently opened agents below pinned agents. History stays in this browser, separate for each workspace.',
    'Recent agents to show',
  ],
  zh: [
    '最近使用的智能体',
    '在已固定的智能体下方显示最近打开的智能体。记录仅保存在本机浏览器，各工作区相互独立。',
    '最近使用的智能体数量',
  ],
  zh_TW: [
    '最近使用的代理程式',
    '在已釘選的代理程式下方顯示最近開啟的代理程式。記錄僅保存在本機瀏覽器，各工作區相互獨立。',
    '最近使用的代理程式數量',
  ],
  ja: [
    '最近使ったエージェント',
    '固定済みのエージェントの下に最近開いたエージェントを表示します。履歴はワークスペースごとにこのブラウザにのみ保存されます。',
    '表示する最近のエージェント数',
  ],
  ko: [
    '최근 사용한 에이전트',
    '고정한 에이전트 아래에 최근 연 에이전트를 표시합니다. 기록은 작업공간별로 이 브라우저에만 저장됩니다.',
    '최근 에이전트 표시 개수',
  ],
  fr: [
    'Agents récents',
    'Affichez les agents récents sous les agents épinglés. L’historique reste dans ce navigateur, séparé par espace de travail.',
    'Nombre d’agents récents à afficher',
  ],
  es: [
    'Agentes recientes',
    'Muestra los agentes recientes debajo de los fijados. El historial de cada espacio de trabajo se guarda solo en este navegador.',
    'Número de agentes recientes',
  ],
  pt: [
    'Agentes recentes',
    'Veja os agentes recentes abaixo dos fixados. O histórico de cada espaço de trabalho fica apenas neste navegador.',
    'Número de agentes recentes',
  ],
  ru: [
    'Недавние агенты',
    'Показывать недавно открытых агентов под закреплёнными. История хранится только в этом браузере отдельно для каждого рабочего пространства.',
    'Количество недавних агентов',
  ],
  ar: [
    'الوكلاء الأخيرون',
    'اعرض الوكلاء الذين فتحتهم مؤخرًا أسفل الوكلاء المثبتين. يُحفظ السجل في هذا المتصفح فقط لكل مساحة عمل على حدة.',
    'عدد الوكلاء الأخيرين المعروضين',
  ],
});

export const ENTERPRISE_WATERMARK_PREVIEW_MANIFEST = enterpriseTool('watermark-preview', {
  en: [
    'Preview without watermark',
    'Hide a detected visible watermark locally in generated replies and the gallery viewer. The original stays unchanged.',
  ],
  zh: ['无水印预览', '在本机隐藏回答生成图片和图库大图中识别到的可见水印，保留原图。'],
  zh_TW: ['無浮水印預覽', '在本機隱藏回覆生成圖片和圖庫大圖中辨識到的可見浮水印，保留原圖。'],
  ja: [
    '透かしなしでプレビュー',
    '回答の生成画像とギャラリーの拡大表示で、検出した透かしを端末上で非表示にします。元画像は変わりません。',
  ],
  ko: [
    '워터마크 없이 미리보기',
    '답변에서 생성한 이미지와 갤러리 확대 화면에서 감지한 워터마크를 기기에서 숨깁니다. 원본은 유지됩니다.',
  ],
  fr: [
    'Aperçu sans filigrane',
    'Masque localement le filigrane visible détecté sur les images générées des réponses et dans la visionneuse de la galerie. L’original est conservé.',
  ],
  es: [
    'Vista previa sin marca de agua',
    'Oculta localmente la marca de agua visible detectada en las imágenes generadas de las respuestas y en el visor de la galería. Conserva el original.',
  ],
  pt: [
    'Prévia sem marca d’água',
    'Oculta localmente a marca d’água visível detectada nas imagens geradas das respostas e no visualizador da galeria. Mantém o original.',
  ],
  ru: [
    'Просмотр без водяного знака',
    'Локально скрывает обнаруженный видимый водяной знак на изображениях из ответов и при просмотре в галерее. Оригинал сохраняется.',
  ],
  ar: [
    'معاينة بلا علامة مائية',
    'إخفاء العلامة المائية المرئية المكتشفة محليًا في الصور المنشأة في الردود وعارض المعرض مع الاحتفاظ بالأصل.',
  ],
});

export const ENTERPRISE_WATERMARK_DOWNLOAD_MANIFEST = enterpriseTool('watermark-download', {
  en: [
    'Save PNG without watermark',
    'Add a separate PNG button when a visible watermark is detected in generated replies or the gallery viewer. Native downloads keep the original.',
  ],
  zh: [
    '保存无水印 PNG',
    '在回答生成图片或图库大图中识别到可见水印时，另加 PNG 保存按钮。原下载按钮仍保存原图。',
  ],
  zh_TW: [
    '儲存無浮水印 PNG',
    '在回覆生成圖片或圖庫大圖中辨識到可見浮水印時，另加 PNG 儲存按鈕。原下載按鈕仍儲存原圖。',
  ],
  ja: [
    '透かしなしの PNG を保存',
    '回答の生成画像やギャラリーの拡大表示で透かしを検出したときに PNG 保存ボタンを追加します。既存のボタンでは元画像を保存します。',
  ],
  ko: [
    '워터마크 없이 PNG 저장',
    '답변에서 생성한 이미지나 갤러리 확대 화면에서 워터마크를 감지하면 PNG 저장 버튼을 추가합니다. 기존 버튼은 원본을 저장합니다.',
  ],
  fr: [
    'Enregistrer le PNG sans filigrane',
    'Ajoute un bouton PNG si un filigrane visible est détecté sur les images générées des réponses ou dans la galerie agrandie. Le bouton habituel conserve l’original.',
  ],
  es: [
    'Guardar PNG sin marca de agua',
    'Añade un botón PNG si se detecta una marca de agua visible en las imágenes generadas de las respuestas o el visor de la galería. La descarga habitual conserva el original.',
  ],
  pt: [
    'Salvar PNG sem marca d’água',
    'Adiciona um botão PNG ao detectar uma marca d’água visível em imagens geradas nas respostas ou no visualizador da galeria. O botão original mantém a imagem original.',
  ],
  ru: [
    'Сохранить PNG без водяного знака',
    'Добавляет кнопку PNG при обнаружении видимого водяного знака на изображениях из ответов или в просмотрщике галереи. Штатная кнопка сохраняет оригинал.',
  ],
  ar: [
    'حفظ PNG بلا علامة مائية',
    'إضافة زر PNG منفصل عند اكتشاف علامة مائية مرئية في صور الردود المنشأة أو عارض المعرض. يحتفظ زر التنزيل الأصلي بالصورة الأصلية.',
  ],
});
