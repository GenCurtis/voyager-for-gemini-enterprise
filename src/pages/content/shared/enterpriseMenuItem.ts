import { isUserEvent } from '@/core/utils/userEvent';

/** Fresh Material items participate in native focus navigation without copying
 * the original command's identity, listeners or telemetry. */
export function enterpriseMenuItem(icon: SVGSVGElement, activate: () => void) {
  const entry = document.createElement('md-menu-item');
  const headline = document.createElement('div');
  headline.slot = 'headline';
  const start = document.createElement('md-icon');
  // Material normally fills SVG paths. These local icons are outlines.
  icon.style.fill = 'none';
  start.append(icon);
  start.slot = 'start';
  start.setAttribute('aria-hidden', 'true');
  entry.append(headline, start);
  const choose = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (isUserEvent(event)) activate();
  };
  entry.addEventListener('click', choose, true);
  entry.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' || event.key === ' ') choose(event);
    },
    true,
  );
  return { entry, headline };
}
