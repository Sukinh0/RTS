import { describe, expect, it } from 'vitest';
import { pickLang } from './i18n';

describe('pickLang', () => {
  it('follows the address, then the clicked flag, then the browser', () => {
    expect(pickLang('?lang=en', 'pt', 'pt-BR')).toBe('en');
    expect(pickLang('', 'en', 'pt-BR')).toBe('en');
    expect(pickLang('', null, 'pt-PT')).toBe('pt');
    expect(pickLang('', null, 'es-AR')).toBe('en');
  });

  it('ignores unknown values', () => {
    expect(pickLang('?lang=fr', 'xx', undefined)).toBe('pt');
  });
});
