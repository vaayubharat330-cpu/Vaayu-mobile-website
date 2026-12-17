import React from 'react';
import { useEffect, useState } from '../core.jsx';

export function LangSwitch() {
      const [lang, setLang] = useState(() => (window.VaayuI18n ? window.VaayuI18n.get() : 'en'));
      useEffect(() => {
        const on = (e) => setLang(e.detail);
        window.addEventListener('vaayu-language', on);
        return () => window.removeEventListener('vaayu-language', on);
      }, []);
      const pick = (code) => { if (window.VaayuI18n) window.VaayuI18n.set(code); };
      return (
        <div className="v2-lang" role="group" aria-label="Language" data-no-translate data-testid="lang-switch">
          {[['en', 'EN', 'English'], ['te', 'తె', 'తెలుగు'], ['hi', 'हि', 'हिन्दी']].map(([code, short, full]) => (
            <button key={code} type="button" title={full} aria-pressed={lang === code} className={lang === code ? 'on' : ''} onClick={() => pick(code)} data-testid={`top-lang-${code}`}>{short}</button>
          ))}
        </div>
      );
    }
