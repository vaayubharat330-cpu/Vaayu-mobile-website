import React from 'react';
import { useEffect, useState } from '../core.jsx';

// ---- New design (Brand Guidelines v1.0): one top bar with the primary logo, the Customer / Business
    // switch and the screen's own buttons. On phones the logo steps down to the V monogram.
    // English / Telugu / Hindi, always in the top bar so anyone can switch, signed in or not.
    // The choice is applied by /vaayu-i18n.js and remembered on this browser (and in the account when signed in).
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
