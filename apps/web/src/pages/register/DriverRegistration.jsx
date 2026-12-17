import React, { useCallback, useEffect, useReducer, useRef } from 'react';
import { D, EXTRA } from './strings.js';

const ORDER = [['PROFILE_PHOTO', true], ['AADHAAR', false], ['PAN', true], ['BANK_PASSBOOK', false], ['DRIVING_LICENSE', true], ['RC', false], ['PUC', false], ['INSURANCE', false], ['VEHICLE_PHOTO', true]];
const GROUP_OF = { PROFILE_PHOTO: 'selfie', AADHAAR: 'aadhaar', PAN: 'pan', BANK_PASSBOOK: 'bank', DRIVING_LICENSE: 'license', RC: 'rc', PUC: 'puc', INSURANCE: 'insurance', VEHICLE_PHOTO: 'vehicle' };
const LOCALE = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN' };
const NET_FAIL = 'Could not reach Vaayu. Check your connection and try again.';
const SAVE_FAIL = 'Could not save. Check your details and try again.';

function initialState() {
  const s = { lang: 'en', muted: false, token: null, driverId: null, phone: '', todo: [], index: 0, total: 0, details: {}, tries: {}, stage: 'login', form: {}, feedback: null, good: false, busy: false };
  try { s.lang = localStorage.getItem('vaayu_reg_lang') || 'en'; s.token = sessionStorage.getItem('vaayu_reg_token'); s.driverId = sessionStorage.getItem('vaayu_reg_id'); } catch (e) { /* storage blocked */ }
  return s;
}

// The photo is shrunk in the browser first so a slow connection still works.
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 1600; const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => reject(new Error('image'));
    img.src = url;
  });
}

export default function DriverRegistration() {
  // One mutable store, re-rendered after each change: the steps depend on each other and on server answers.
  const store = useRef(null);
  if (!store.current) store.current = initialState();
  const S = store.current;
  const [, redraw] = useReducer(n => n + 1, 0);
  const fileInput = useRef(null);

  const t = en => { if (S.lang === 'en') return en; return (EXTRA[S.lang] && EXTRA[S.lang][en]) || (D.STR[S.lang] && D.STR[S.lang][en]) || en; };
  const say = en => {
    if (S.muted || !('speechSynthesis' in window)) return;
    try { window.speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t(en)); u.lang = LOCALE[S.lang]; u.rate = 0.9; window.speechSynthesis.speak(u); } catch (e) { /* no speech */ }
  };
  const stopVoice = () => { try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) { /* no speech */ } };
  const api = (method, url, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(S.token ? { Authorization: 'Bearer ' + S.token } : {}) }, body: body ? JSON.stringify(body) : undefined })
    .then(r => r.json().catch(() => ({})).then(d => ({ ok: r.ok, status: r.status, data: d })));
  const set = patch => { Object.assign(S, patch); redraw(); };
  const netFail = () => set({ busy: false, good: false, feedback: t(NET_FAIL) });
  const fail = r => set({ good: false, feedback: (r && r.data && r.data.error) || t(SAVE_FAIL) });

  const repeat = () => {
    if (S.stage === 'consent') say(D.EN.consent);
    else if (S.stage === 'profile') say(D.EN.profile);
    else if (S.stage === 'bank') say(D.EN.bank);
    else if (S.stage === 'doc' && S.todo[S.index]) say(D.EN[S.todo[S.index].type]);
  };

  const signOut = () => { try { sessionStorage.clear(); } catch (e) { /* ignore */ } set({ token: null, driverId: null, stage: 'login', phone: '' }); };

  const nextDoc = () => {
    while (S.index < S.todo.length && S.todo[S.index].type === 'BANK_PASSBOOK' && S.details.bank) S.index++;
    if (S.index >= S.todo.length) { set({ feedback: null, stage: 'done' }); say('All your documents are in. We will tell you as soon as you are approved.'); return; }
    set({ feedback: null, stage: 'doc' }); say(D.EN[S.todo[S.index].type]);
  };
  const afterConsent = () => {
    if (!S.details.fullName || !S.details.currentAddress) { set({ stage: 'profile', feedback: null }); say(D.EN.profile); } else nextDoc();
  };
  const start = () => {
    set({ stage: 'loading' });
    const id = encodeURIComponent(S.driverId);
    Promise.all([api('GET', '/api/documents?driver_id=' + id), api('GET', '/api/documents/consent?driver_id=' + id), api('GET', '/api/driver/messages?driver_id=' + id)]).then(rs => {
      if (rs[0].status === 401) { signOut(); return; }
      const cl = ((rs[0].data.kyc_summary || {}).checklist) || {};
      const all = ORDER.map(o => { const e = cl[GROUP_OF[o[0]]] || {}; return { type: o[0], required: o[1], verified: e.status === 'VERIFIED' || e.verified === true }; });
      S.total = all.length; S.todo = all.filter(x => !x.verified); S.index = 0;
      S.details = (rs[2].data && rs[2].data.details) || {};
      if (!(rs[1].data && rs[1].data.consent)) { set({ stage: 'consent' }); say(D.EN.consent); } else afterConsent();
    }).catch(netFail);
  };

  useEffect(() => { if (S.token && S.driverId) start(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const upload = file => {
    const item = S.todo[S.index];
    set({ busy: true, feedback: null }); say('Checking your photo.');
    shrink(file).then(data => api('POST', '/api/documents/upload', { driver_id: S.driverId, doc_type: item.type, document_type: item.type, image_data: data })).then(r => {
      S.busy = false;
      const v = r.data.verification || {}; const decision = String(v.decision || r.data.status || '');
      if (r.ok) {
        const verified = decision === 'VERIFIED' || decision === 'AI_APPROVED';
        set({ good: true, feedback: t(verified ? 'Verified. Thank you.' : 'Received. We will check it and tell you.') });
        say(verified ? 'Verified. Thank you.' : 'Received. We will check it and tell you.');
        setTimeout(() => { S.index++; nextDoc(); }, 1200);
        return;
      }
      S.tries[item.type] = (S.tries[item.type] || 0) + 1;
      const msg = (r.data.messages && r.data.messages[0]) || 'This photo could not be used. Please try again.';
      set({ good: false, feedback: msg }); say(msg);
    }).catch(netFail);
  };

  const Feedback = () => (S.feedback ? <div className={'msg ' + (S.good ? 'ok' : 'err')} id="fb">{S.feedback}</div> : null);
  const Field = ({ id, label, type = 'text', max = 200 }) => (
    <>
      <label htmlFor={id}>{t(label)}</label>
      <input id={id} type={type} maxLength={max} autoComplete="off" value={S.form[id] || ''} onChange={e => { S.form[id] = e.target.value; redraw(); }} />
    </>
  );
  const val = id => (S.form[id] || '').trim();

  let view;
  if (S.stage === 'login') {
    view = (
      <div className="card">
        <h1>{t('Your driver registration')}</h1>
        {S.phone ? (
          <>
            <p className="muted">{'+91 ' + S.phone}</p>
            <label>{t('Verification code')}</label>
            <input id="code" type="text" maxLength={6} inputMode="numeric" value={S.form.code || ''} onChange={e => { S.form.code = e.target.value; redraw(); }} />
            <Feedback />
            <button id="verify" onClick={() => {
              S.busy = true;
              api('POST', '/api/auth/verify-otp', { phone: S.phone, otp: (S.form.code || '').trim(), role: 'DRIVER' }).then(r => {
                S.busy = false;
                if (!r.ok || !r.data.token) { set({ good: false, feedback: r.data.error || t(SAVE_FAIL) }); return; }
                S.token = r.data.token; S.driverId = (r.data.user && r.data.user.id) || (r.data.profile && r.data.profile.id);
                try { sessionStorage.setItem('vaayu_reg_token', S.token); sessionStorage.setItem('vaayu_reg_id', S.driverId); } catch (e) { /* storage blocked */ }
                S.feedback = null; start();
              }).catch(netFail);
            }}>{t('Sign in')}</button>
          </>
        ) : (
          <>
            <label>{t('Phone number')}</label>
            <input id="phone" type="tel" maxLength={10} inputMode="numeric" value={S.form.phone || ''} onChange={e => { S.form.phone = e.target.value; redraw(); }} />
            <Feedback />
            <button id="send" onClick={() => {
              const p = (S.form.phone || '').replace(/\D/g, '').slice(-10);
              api('POST', '/api/auth/send-otp', { phone: p, role: 'DRIVER' }).then(r => {
                if (!r.ok) { set({ good: false, feedback: r.data.error || t(SAVE_FAIL) }); return; }
                set({ phone: p, feedback: null });
              }).catch(netFail);
            }}>{t('Send code')}</button>
          </>
        )}
      </div>
    );
  } else if (S.stage === 'loading') {
    view = <div className="card">...</div>;
  } else if (S.stage === 'consent') {
    view = (
      <div className="card">
        <h1>{t('Before we start')}</h1>
        <p>{t(D.EN.consent)}</p>
        <Feedback />
        <button className="link" type="button" onClick={repeat}>{t('Say it again')}</button>
        <button id="agree" onClick={() => {
          api('POST', '/api/documents/consent', { driver_id: S.driverId, agreed: true, version: 'v1', language: S.lang, channel: 'WEB' }).then(r => {
            if (!r.ok) { set({ good: false, feedback: t(SAVE_FAIL) }); return; }
            afterConsent();
          }).catch(netFail);
        }}>{t('I agree')}</button>
      </div>
    );
  } else if (S.stage === 'profile') {
    view = (
      <div className="card">
        <h1>{t('About you')}</h1>
        <p>{t(D.EN.profile)}</p>
        {Field({ id: 'f_name', label: 'Full name' })}
        {Field({ id: 'f_addr', label: 'Current address (house, street, area)' })}
        {Field({ id: 'f_city', label: 'City' })}
        {Field({ id: 'f_pin', label: 'Pincode', max: 6 })}
        <Feedback />
        <button className="link" type="button" onClick={repeat}>{t('Say it again')}</button>
        <button id="save_profile" onClick={() => {
          api('POST', '/api/documents/personal-details', { driver_id: S.driverId, full_name: val('f_name'), current_address: { line: val('f_addr'), city: val('f_city'), pincode: val('f_pin') } }).then(r => {
            if (!r.ok) { fail(r); return; }
            S.details.fullName = val('f_name'); S.details.currentAddress = true; nextDoc();
          }).catch(netFail);
        }}>{t('Continue')}</button>
      </div>
    );
  } else if (S.stage === 'bank') {
    view = (
      <div className="card">
        <h1>{t('Bank details')}</h1>
        <p>{t(D.EN.bank)}</p>
        {Field({ id: 'f_holder', label: 'Account holder name' })}
        {Field({ id: 'f_ifsc', label: 'IFSC code', max: 11 })}
        {Field({ id: 'f_acc', label: 'Account number', max: 18 })}
        <Feedback />
        <button id="save_bank" onClick={() => {
          api('POST', '/api/documents/personal-details', { driver_id: S.driverId, bank: { holderName: val('f_holder'), ifsc: val('f_ifsc'), accountNumber: val('f_acc') } }).then(r => {
            if (!r.ok) { fail(r); return; }
            S.details.bank = true; S.index++; nextDoc();
          }).catch(netFail);
        }}>{t('Save')}</button>
        <button className="link" type="button" onClick={() => { set({ stage: 'doc', feedback: null }); say(D.EN.BANK_PASSBOOK); }}>{t('Take a photo of the passbook instead')}</button>
      </div>
    );
  } else if (S.stage === 'doc') {
    const item = S.todo[S.index];
    const done = S.total - S.todo.length + S.index;
    view = (
      <div className="card">
        <p className="muted">{t('Step') + ' ' + Math.min(done + 1, S.total) + ' / ' + S.total}</p>
        <div className="bar-progress"><i style={{ width: (S.total ? Math.round(done / S.total * 100) : 0) + '%' }} /></div>
        <h1>{t(D.TITLES[item.type])}</h1>
        <p>{t(D.EN[item.type])}</p>
        {S.busy ? <p className="muted">{t('Checking your photo...')}</p> : <Feedback />}
        {(S.tries[item.type] || 0) >= 3 ? <p className="muted">{t('Still not working? A person can help you on WhatsApp.')}</p> : null}
        <button className="link" type="button" onClick={repeat}>{t('Say it again')}</button>
        <input type="file" accept="image/*" id="file" ref={fileInput} capture={item.type === 'PROFILE_PHOTO' ? 'user' : 'environment'}
          onChange={e => { const f = e.target.files && e.target.files[0]; if (f) upload(f); }} />
        <button id="take" disabled={S.busy} onClick={() => { fileInput.current.value = ''; fileInput.current.click(); }}>{S.feedback && !S.good ? t('Try again') : t('Take photo')}</button>
        {item.type === 'BANK_PASSBOOK' ? <button className="alt" id="type_bank" onClick={() => { set({ stage: 'bank', feedback: null }); say(D.EN.bank); }}>{t('Type bank details instead')}</button> : null}
        {item.required ? null : <button className="alt" id="skip" onClick={() => { S.index++; nextDoc(); }}>{t('Skip for now')}</button>}
      </div>
    );
  } else {
    view = <div className="card"><h1>✓</h1><p>{t('All your documents are in. We will tell you as soon as you are approved.')}</p></div>;
  }

  return (
    <>
      <header className="bar">
        <span className="logo">Vaayu</span>
        <select id="lang" aria-label="Language" value={S.lang} onChange={e => { const lang = e.target.value; try { localStorage.setItem('vaayu_reg_lang', lang); } catch (err) { /* ignore */ } S.lang = lang; set({}); repeat(); }}>
          <option value="en">English</option>
          <option value="hi">हिन्दी</option>
          <option value="te">తెలుగు</option>
        </select>
        <button id="mute" className="ghost" type="button" onClick={() => { S.muted = !S.muted; if (S.muted) stopVoice(); else repeat(); redraw(); }}>{S.muted ? t('Voice off') : t('Voice on')}</button>
      </header>
      <main id="app">{view}</main>
    </>
  );
}
