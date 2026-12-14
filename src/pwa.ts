import { tr } from './i18n';
import { registerSW } from 'virtual:pwa-register';

/** Registers the service worker and offers a new version instead of swapping it mid-match. */
export function installPwa(): void {
  const update = registerSW({
    onNeedRefresh() {
      const notice = document.createElement('button');
      notice.id = 'update-notice';
      notice.type = 'button';
      notice.textContent = tr('Nova versão disponível. Toque para atualizar.', 'New version available. Tap to update.');
      notice.addEventListener('click', () => void update(true));
      document.body.append(notice);
    },
  });
}
