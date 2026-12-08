import { describe, it, expect } from 'vitest';
import { alternateUrls, langFromPath, localePath, stripLang } from './lang';

describe('言語と URL', () => {
  it('URL のパスから言語を決める', () => {
    expect(langFromPath('/')).toBe('ja');
    expect(langFromPath('/mypage')).toBe('ja');
    expect(langFromPath('/en')).toBe('en');
    expect(langFromPath('/en/login')).toBe('en');
    // /en で始まっていても、別の名前なら日本語
    expect(langFromPath('/entry')).toBe('ja');
  });
  it('言語の部分を除く', () => {
    expect(stripLang('/en/login')).toBe('/login');
    expect(stripLang('/en')).toBe('/');
    expect(stripLang('/mypage')).toBe('/mypage');
  });
  it('その言語のパスにする', () => {
    expect(localePath('ja', '/login')).toBe('/login');
    expect(localePath('en', '/login')).toBe('/en/login');
    expect(localePath('en', '/')).toBe('/en');
    expect(localePath('en', '/login?relogin=1')).toBe('/en/login?relogin=1');
    expect(localePath('en', '?tab=setting')).toBe('/en?tab=setting');
  });
  it('canonical と hreflang', () => {
    expect(alternateUrls('/en/login')).toEqual({
      canonical: 'https://fms-iput.app/en/login',
      ja: 'https://fms-iput.app/login',
      en: 'https://fms-iput.app/en/login',
      xDefault: 'https://fms-iput.app/login',
    });
    expect(alternateUrls('/').canonical).toBe('https://fms-iput.app/');
    expect(alternateUrls('/').en).toBe('https://fms-iput.app/en');
  });
});
