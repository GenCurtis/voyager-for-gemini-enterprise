import { buildKatexExportStyles } from './katexExportStyles';

/** Shared print geometry and host-page isolation. Call inside @media print. */
export function buildPDFPageStyles({
  bodyClass,
  containerId,
  coverClass,
}: {
  bodyClass: string;
  containerId: string;
  coverClass: string;
}): string {
  const body = `body.${bodyClass}`;
  const container = `${body} #${containerId}`;
  return `
    @page {
      margin: 2cm;
      size: A4;
    }

    /* Full-screen app styles can clip every page after the cover. */
    html:has(> ${body}), ${body} {
      height: auto !important;
      max-height: none !important;
      overflow: visible !important;
      background: #fff !important;
    }
    /* Let @page own the margins so the cover fits on exactly one page. */
    ${body} {
      margin: 0 !important;
      padding: 0 !important;
    }
    ${body} .${coverClass} {
      min-height: calc(297mm - 4cm);
      page-break-after: always;
      margin: 0;
      padding: 0;
      border: none;
    }

    ${body} > *:not(#${containerId}) {
      display: none !important;
      visibility: hidden !important;
    }
    ${container} {
      display: block !important;
      visibility: visible !important;
    }
    ${container},
    ${container} * {
      visibility: visible !important;
    }

    /* Gemini immersive mode can force descendants to display:none. */
    ${container} * {
      display: revert !important;
    }
    ${container} a {
      overflow-wrap: anywhere;
    }

    ${buildKatexExportStyles(container, true)}

    /* Preserve KaTeX layout primitives after the global display override above.
       Without these, sub/sup scripts (e.g. x_1) may become misaligned in PDF print. */
    ${container} .katex-display,
    ${container} .katex-display > .katex,
    ${container} .katex-display > .katex > .katex-html {
      display: block !important;
    }

    ${container} .katex .base,
    ${container} .katex .strut,
    ${container} .katex .vlist > span > span,
    ${container} .katex .mspace,
    ${container} .katex .mfrac .frac-line,
    ${container} .katex .rule,
    ${container} .katex .hline,
    ${container} .katex .hdashline,
    ${container} .katex .overline .overline-line,
    ${container} .katex .underline .underline-line,
    ${container} .katex .nulldelimiter,
    ${container} .katex .clap > .fix,
    ${container} .katex .llap > .fix,
    ${container} .katex .rlap > .fix,
    ${container} .katex .mtable .vertical-separator,
    ${container} .katex .mtable .arraycolsep,
    ${container} .katex .cd-vert-arrow,
    ${container} .katex .cd-label-left,
    ${container} .katex .cd-label-right {
      display: inline-block !important;
    }

    ${container} .katex .vlist-t {
      display: inline-table !important;
    }

    ${container} .katex .vlist-r {
      display: table-row !important;
    }

    ${container} .katex .vlist,
    ${container} .katex .vlist-s {
      display: table-cell !important;
    }

    ${container} .katex .vlist > span,
    ${container} .katex .katex-html > .newline,
    ${container} .katex .overlay,
    ${container} .katex svg,
    ${container} .katex .stretchy {
      display: block !important;
    }

    ${container} .katex .vbox,
    ${container} .katex .hbox,
    ${container} .katex .thinbox {
      display: inline-flex !important;
    }
  `;
}
