import React, { useEffect, useState } from 'react';

// Language buttons on the product pages. The texts themselves are swapped by /vaayu-i18n.js.
const LANGS = [['en', 'EN', 'English'], ['te', 'తె', 'తెలుగు'], ['hi', 'हि', 'हिन्दी']];
const current = () => (window.VaayuI18n ? window.VaayuI18n.get() : 'en');

export default function LangSwitch({ as: Tag = 'div', className, withTitles = false }) {
  const [lang, setLang] = useState('en');
  useEffect(() => {
    const sync = () => setLang(current());
    sync();
    window.addEventListener('vaayu-language', sync);
    return () => window.removeEventListener('vaayu-language', sync);
  }, []);
  const choose = code => { if (window.VaayuI18n) window.VaayuI18n.set(code); setLang(current()); };
  const props = Tag === 'div' ? { role: 'group', 'aria-label': 'Language' } : {};
  return (
    <Tag className={className} data-no-translate {...props}>
      {LANGS.map(([code, label, title]) => (
        <button key={code} type="button" data-lang={code} title={withTitles ? title : undefined}
          className={lang === code ? 'on' : undefined} aria-pressed={lang === code ? 'true' : 'false'}
          onClick={() => choose(code)}>{label}</button>
      ))}
    </Tag>
  );
}
