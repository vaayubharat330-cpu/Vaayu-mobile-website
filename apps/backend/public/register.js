'use strict';
(function () {
  var D = {"EN": {"consent": "To approve you as a driver, we check your documents and your identity, and we may run a police verification. We keep your photos and details safely and use them only for this. Do you agree?", "profile": "First, tell us about you. Type your full name as it is on your documents, and your current address. We already have your phone number from sign in.", "bank": "Type your bank details. We keep only the account holder name, the IFSC code and the last four digits of the account number.", "PROFILE_PHOTO": "Take a selfie in good light. Look straight at the camera, and take off your cap or sunglasses.", "AADHAAR": "Take a photo of the front of your Aadhaar card. We keep only the last four digits. You can skip this for now.", "PAN": "Now take a photo of your PAN card. Keep all four corners inside the frame.", "BANK_PASSBOOK": "Take a photo of the first page of your bank passbook, or a cancelled cheque. The account number and IFSC code must be clear. Or type your bank details instead.", "DRIVING_LICENSE": "Please take a clear photo of your driving licence. Keep the whole card inside the frame, with no glare.", "RC": "Take a photo of your vehicle registration certificate, the RC. You can skip this for now.", "PUC": "Take a photo of your pollution certificate, the PUC. You can skip this for now.", "INSURANCE": "Take a photo of your vehicle insurance. You can skip this if you do not have it yet.", "VEHICLE_PHOTO": "Take a photo of your vehicle. The number plate must be large and sharp."}, "TITLES": {"PROFILE_PHOTO": "Selfie", "AADHAAR": "Aadhaar card", "PAN": "PAN card", "BANK_PASSBOOK": "Bank passbook", "DRIVING_LICENSE": "Driving licence", "RC": "Vehicle RC", "PUC": "Pollution certificate (PUC)", "INSURANCE": "Vehicle insurance", "VEHICLE_PHOTO": "Vehicle photo"}, "STR": {"hi": {"To approve you as a driver, we check your documents and your identity, and we may run a police verification. We keep your photos and details safely and use them only for this. Do you agree?": "आपको ड्राइवर के रूप में मंज़ूरी देने के लिए हम आपके दस्तावेज़ और पहचान जाँचते हैं, और पुलिस वेरिफ़िकेशन भी करा सकते हैं। आपकी फ़ोटो और जानकारी सुरक्षित रखी जाती है और सिर्फ़ इसी काम में इस्तेमाल होती है। क्या आप सहमत हैं?", "First, tell us about you. Type your full name as it is on your documents, and your current address. We already have your phone number from sign in.": "पहले अपने बारे में बताइए। दस्तावेज़ों पर जैसा लिखा है वैसा पूरा नाम और अपना मौजूदा पता टाइप करें। आपका फ़ोन नंबर हमारे पास साइन इन से पहले ही है।", "Type your bank details. We keep only the account holder name, the IFSC code and the last four digits of the account number.": "अपनी बैंक की जानकारी टाइप करें। हम सिर्फ़ खाताधारक का नाम, IFSC कोड और खाता नंबर के आख़िरी चार अंक रखते हैं।", "Take a selfie in good light. Look straight at the camera, and take off your cap or sunglasses.": "अच्छी रोशनी में सेल्फ़ी लें। सीधे कैमरे की ओर देखें और टोपी या चश्मा उतार दें।", "Take a photo of the front of your Aadhaar card. We keep only the last four digits. You can skip this for now.": "अपने आधार कार्ड के आगे के हिस्से की फ़ोटो लें। हम सिर्फ़ आख़िरी चार अंक रखते हैं। अभी चाहें तो इसे छोड़ सकते हैं।", "Now take a photo of your PAN card. Keep all four corners inside the frame.": "अब अपने पैन कार्ड की फ़ोटो लें। चारों कोने फ़्रेम के अंदर रखें।", "Take a photo of the first page of your bank passbook, or a cancelled cheque. The account number and IFSC code must be clear. Or type your bank details instead.": "अपनी बैंक पासबुक के पहले पन्ने या कैंसल चेक की फ़ोटो लें। खाता नंबर और IFSC कोड साफ़ दिखने चाहिए। या बैंक की जानकारी टाइप करें।", "Please take a clear photo of your driving licence. Keep the whole card inside the frame, with no glare.": "कृपया अपने ड्राइविंग लाइसेंस की साफ़ फ़ोटो लें। पूरा कार्ड फ़्रेम के अंदर रखें, चमक न पड़े।", "Take a photo of your vehicle registration certificate, the RC. You can skip this for now.": "अपने वाहन के पंजीकरण प्रमाणपत्र, यानी RC की फ़ोटो लें। अभी चाहें तो इसे छोड़ सकते हैं।", "Take a photo of your pollution certificate, the PUC. You can skip this for now.": "अपने प्रदूषण प्रमाणपत्र, यानी PUC की फ़ोटो लें। अभी चाहें तो इसे छोड़ सकते हैं।", "Take a photo of your vehicle insurance. You can skip this if you do not have it yet.": "अपने वाहन के बीमे की फ़ोटो लें। अगर अभी नहीं है तो छोड़ सकते हैं।", "Take a photo of your vehicle. The number plate must be large and sharp.": "अपनी गाड़ी की फ़ोटो लें। नंबर प्लेट बड़ी और साफ़ दिखनी चाहिए।", "Selfie": "सेल्फ़ी", "Aadhaar card": "आधार कार्ड", "PAN card": "पैन कार्ड", "Bank passbook": "बैंक पासबुक", "Driving licence": "ड्राइविंग लाइसेंस", "Vehicle RC": "वाहन RC", "Pollution certificate (PUC)": "प्रदूषण प्रमाणपत्र (PUC)", "Vehicle insurance": "वाहन बीमा", "Vehicle photo": "गाड़ी की फ़ोटो", "Before we start": "शुरू करने से पहले", "I agree": "मैं सहमत हूँ", "Not now": "अभी नहीं", "About you": "आपके बारे में", "Full name": "पूरा नाम", "Current address (house, street, area)": "मौजूदा पता (मकान, गली, इलाका)", "City": "शहर", "Pincode": "पिन कोड", "Continue": "आगे बढ़ें", "Bank details": "बैंक की जानकारी", "Account holder name": "खाताधारक का नाम", "IFSC code": "IFSC कोड", "Account number": "खाता नंबर", "Save": "सहेजें", "Take photo": "फ़ोटो लें", "Try again": "फिर कोशिश करें", "Skip for now": "अभी छोड़ें", "Type bank details instead": "इसके बजाय बैंक की जानकारी टाइप करें", "Take a photo of the passbook instead": "इसके बजाय पासबुक की फ़ोटो लें", "Checking your photo...": "आपकी फ़ोटो जाँच रहे हैं...", "Verified. Thank you.": "सत्यापित हो गया। धन्यवाद।", "Received. We will check it and tell you.": "मिल गया। हम जाँचकर आपको बताएँगे।", "Say it again": "फिर से सुनें", "All your documents are in. We will tell you as soon as you are approved.": "आपके सभी दस्तावेज़ मिल गए। मंज़ूरी मिलते ही हम आपको बताएँगे।", "Still not working? A person can help you on WhatsApp.": "अब भी नहीं हो रहा? एक व्यक्ति WhatsApp पर आपकी मदद कर सकता है।", "Step": "चरण", "Send code": "कोड भेजें", "Sign in": "साइन इन", "Could not save. Check your details and try again.": "सेव नहीं हो सका। अपनी जानकारी जाँचकर फिर कोशिश करें।"}, "te": {"To approve you as a driver, we check your documents and your identity, and we may run a police verification. We keep your photos and details safely and use them only for this. Do you agree?": "మిమ్మల్ని డ్రైవర్‌గా ఆమోదించడానికి మేము మీ పత్రాలను, గుర్తింపును తనిఖీ చేస్తాము, పోలీస్ వెరిఫికేషన్ కూడా చేయవచ్చు. మీ ఫోటోలు, వివరాలు భద్రంగా ఉంచి దీనికి మాత్రమే వాడతాము. మీరు అంగీకరిస్తున్నారా?", "First, tell us about you. Type your full name as it is on your documents, and your current address. We already have your phone number from sign in.": "ముందుగా మీ గురించి చెప్పండి. పత్రాలపై ఉన్నట్లు మీ పూర్తి పేరు, ప్రస్తుత చిరునామా టైప్ చేయండి. మీ ఫోన్ నంబర్ సైన్ ఇన్ నుండి మా దగ్గర ఇప్పటికే ఉంది.", "Type your bank details. We keep only the account holder name, the IFSC code and the last four digits of the account number.": "మీ బ్యాంక్ వివరాలు టైప్ చేయండి. మేము ఖాతాదారు పేరు, IFSC కోడ్, ఖాతా నంబర్ చివరి నాలుగు అంకెలు మాత్రమే ఉంచుతాము.", "Take a selfie in good light. Look straight at the camera, and take off your cap or sunglasses.": "మంచి వెలుతురులో సెల్ఫీ తీసుకోండి. నేరుగా కెమెరా వైపు చూడండి, టోపీ లేదా కళ్లద్దాలు తీసేయండి.", "Take a photo of the front of your Aadhaar card. We keep only the last four digits. You can skip this for now.": "మీ ఆధార్ కార్డ్ ముందు భాగం ఫోటో తీసుకోండి. మేము చివరి నాలుగు అంకెలు మాత్రమే ఉంచుతాము. ఇప్పుడు కావాలంటే దీన్ని వదిలేయవచ్చు.", "Now take a photo of your PAN card. Keep all four corners inside the frame.": "ఇప్పుడు మీ పాన్ కార్డ్ ఫోటో తీయండి. నాలుగు మూలలు ఫ్రేమ్ లోపల ఉండాలి.", "Take a photo of the first page of your bank passbook, or a cancelled cheque. The account number and IFSC code must be clear. Or type your bank details instead.": "మీ బ్యాంక్ పాస్‌బుక్ మొదటి పేజీ లేదా రద్దు చేసిన చెక్ ఫోటో తీసుకోండి. ఖాతా నంబర్, IFSC కోడ్ స్పష్టంగా కనిపించాలి. లేదా బ్యాంక్ వివరాలను టైప్ చేయండి.", "Please take a clear photo of your driving licence. Keep the whole card inside the frame, with no glare.": "దయచేసి మీ డ్రైవింగ్ లైసెన్స్ స్పష్టమైన ఫోటో తీయండి. కార్డు మొత్తం ఫ్రేమ్ లోపల ఉంచండి, మెరుపు పడకూడదు.", "Take a photo of your vehicle registration certificate, the RC. You can skip this for now.": "మీ వాహన రిజిస్ట్రేషన్ సర్టిఫికేట్, అంటే RC ఫోటో తీసుకోండి. ఇప్పుడు కావాలంటే దీన్ని వదిలేయవచ్చు.", "Take a photo of your pollution certificate, the PUC. You can skip this for now.": "మీ కాలుష్య నియంత్రణ సర్టిఫికేట్, అంటే PUC ఫోటో తీసుకోండి. ఇప్పుడు కావాలంటే దీన్ని వదిలేయవచ్చు.", "Take a photo of your vehicle insurance. You can skip this if you do not have it yet.": "మీ వాహన బీమా ఫోటో తీసుకోండి. ఇంకా లేకపోతే దీన్ని వదిలేయవచ్చు.", "Take a photo of your vehicle. The number plate must be large and sharp.": "మీ వాహనం ఫోటో తీయండి. నంబర్ ప్లేట్ పెద్దగా, స్పష్టంగా కనిపించాలి.", "Selfie": "సెల్ఫీ", "Aadhaar card": "ఆధార్ కార్డ్", "PAN card": "పాన్ కార్డ్", "Bank passbook": "బ్యాంక్ పాస్‌బుక్", "Driving licence": "డ్రైవింగ్ లైసెన్స్", "Vehicle RC": "వాహన RC", "Pollution certificate (PUC)": "కాలుష్య నియంత్రణ సర్టిఫికేట్ (PUC)", "Vehicle insurance": "వాహన ఇన్సూరెన్స్", "Vehicle photo": "వాహనం ఫోటో", "Before we start": "మొదలుపెట్టే ముందు", "I agree": "నేను అంగీకరిస్తున్నాను", "Not now": "ఇప్పుడు కాదు", "About you": "మీ గురించి", "Full name": "పూర్తి పేరు", "Current address (house, street, area)": "ప్రస్తుత చిరునామా (ఇల్లు, వీధి, ప్రాంతం)", "City": "నగరం", "Pincode": "పిన్ కోడ్", "Continue": "కొనసాగించండి", "Bank details": "బ్యాంక్ వివరాలు", "Account holder name": "ఖాతాదారు పేరు", "IFSC code": "IFSC కోడ్", "Account number": "ఖాతా నంబర్", "Save": "సేవ్ చేయండి", "Take photo": "ఫోటో తీయండి", "Try again": "మళ్ళీ ప్రయత్నించండి", "Skip for now": "ఇప్పుడు వదిలేయండి", "Type bank details instead": "బదులుగా బ్యాంక్ వివరాలు టైప్ చేయండి", "Take a photo of the passbook instead": "బదులుగా పాస్‌బుక్ ఫోటో తీసుకోండి", "Checking your photo...": "మీ ఫోటోను తనిఖీ చేస్తున్నాము...", "Verified. Thank you.": "ధృవీకరించబడింది. ధన్యవాదాలు.", "Received. We will check it and tell you.": "అందింది. మేము తనిఖీ చేసి మీకు చెప్తాము.", "Say it again": "మళ్ళీ వినండి", "All your documents are in. We will tell you as soon as you are approved.": "మీ పత్రాలన్నీ అందాయి. ఆమోదం రాగానే మేము మీకు చెప్తాము.", "Still not working? A person can help you on WhatsApp.": "ఇంకా కావడం లేదా? ఒక వ్యక్తి WhatsApp లో మీకు సహాయం చేయగలరు.", "Step": "దశ", "Send code": "కోడ్ పంపండి", "Sign in": "సైన్ ఇన్", "Could not save. Check your details and try again.": "సేవ్ కాలేదు. మీ వివరాలు చూసుకుని మళ్లీ ప్రయత్నించండి."}}};
  var EXTRA = {
    hi: { 'Phone number': 'फ़ोन नंबर', 'Verification code': 'सत्यापन कोड', 'Your driver registration': 'आपका ड्राइवर पंजीकरण', 'Voice on': 'आवाज़ चालू', 'Voice off': 'आवाज़ बंद', 'Could not reach Vaayu. Check your connection and try again.': 'Vaayu तक नहीं पहुँच सके। कनेक्शन जाँचकर फिर कोशिश करें।' },
    te: { 'Phone number': 'ఫోన్ నంబర్', 'Verification code': 'ధృవీకరణ కోడ్', 'Your driver registration': 'మీ డ్రైవర్ నమోదు', 'Voice on': 'వాయిస్ ఆన్', 'Voice off': 'వాయిస్ ఆఫ్', 'Could not reach Vaayu. Check your connection and try again.': 'Vaayu ను చేరలేకపోయాము. కనెక్షన్ చూసుకుని మళ్లీ ప్రయత్నించండి.' }
  };
  var ORDER = [['PROFILE_PHOTO', true], ['AADHAAR', false], ['PAN', true], ['BANK_PASSBOOK', false], ['DRIVING_LICENSE', true], ['RC', false], ['PUC', false], ['INSURANCE', false], ['VEHICLE_PHOTO', true]];
  var LOCALE = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN' };
  var app = document.getElementById('app'), langSel = document.getElementById('lang'), muteBtn = document.getElementById('mute');
  var S = { lang: 'en', muted: false, token: null, driverId: null, phone: '', todo: [], index: 0, total: 0, details: {}, tries: {}, stage: 'login', form: {}, feedback: null, good: false, busy: false };
  try { S.lang = localStorage.getItem('vaayu_reg_lang') || 'en'; S.token = sessionStorage.getItem('vaayu_reg_token'); S.driverId = sessionStorage.getItem('vaayu_reg_id'); } catch (e) {}
  langSel.value = S.lang;

  function t(en) { if (S.lang === 'en') return en; return (EXTRA[S.lang] && EXTRA[S.lang][en]) || (D.STR[S.lang] && D.STR[S.lang][en]) || en; }
  function say(en) {
    if (S.muted || !('speechSynthesis' in window)) return;
    try { window.speechSynthesis.cancel(); var u = new SpeechSynthesisUtterance(t(en)); u.lang = LOCALE[S.lang]; u.rate = 0.9; window.speechSynthesis.speak(u); } catch (e) {}
  }
  function stopVoice() { try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {} }
  function h(tag, props) {
    var el = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) { if (k === 'class') el.className = props[k]; else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), props[k]); else if (k === 'text') el.textContent = props[k]; else el.setAttribute(k, props[k]); });
    function add(c) { if (c == null || c === false) return; if (Array.isArray(c)) { c.forEach(add); return; } el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }
    for (var i = 2; i < arguments.length; i++) add(arguments[i]);
    return el;
  }
  function api(method, url, body) {
    return fetch(url, { method: method, headers: Object.assign({ 'Content-Type': 'application/json' }, S.token ? { Authorization: 'Bearer ' + S.token } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); });
  }
  function netFail() { S.busy = false; S.good = false; S.feedback = t('Could not reach Vaayu. Check your connection and try again.'); render(); }
  function fb() { return S.feedback ? h('div', { class: 'msg ' + (S.good ? 'ok' : 'err'), id: 'fb', text: S.feedback }) : null; }
  function field(id, label, type, max) {
    var input = h('input', { id: id, type: type || 'text', maxlength: max || 200, autocomplete: 'off' });
    input.value = S.form[id] || '';
    input.addEventListener('input', function () { S.form[id] = input.value; });
    return [h('label', { for: id, text: t(label) }), input];
  }
  function val(id) { return document.getElementById(id).value.trim(); }
  function progress() { var done = S.total - S.todo.length + S.index; return [h('p', { class: 'muted', text: t('Step') + ' ' + Math.min(done + 1, S.total) + ' / ' + S.total }), h('div', { class: 'bar-progress' }, h('i', { style: 'width:' + (S.total ? Math.round(done / S.total * 100) : 0) + '%' }))]; }

  function refreshMute() { muteBtn.textContent = S.muted ? t('Voice off') : t('Voice on'); }
  muteBtn.addEventListener('click', function () { S.muted = !S.muted; if (S.muted) stopVoice(); else repeat(); refreshMute(); });
  langSel.addEventListener('change', function () { S.lang = langSel.value; try { localStorage.setItem('vaayu_reg_lang', S.lang); } catch (e) {} refreshMute(); render(); repeat(); });

  function repeat() {
    if (S.stage === 'consent') say(D.EN.consent);
    else if (S.stage === 'profile') say(D.EN.profile);
    else if (S.stage === 'bank') say(D.EN.bank);
    else if (S.stage === 'doc' && S.todo[S.index]) say(D.EN[S.todo[S.index].type]);
  }

  // ---- sign in with the phone's one-time code ----
  function loginView() {
    var phone = h('input', { id: 'phone', type: 'tel', maxlength: '10', inputmode: 'numeric' });
    var code = h('input', { id: 'code', type: 'text', maxlength: '6', inputmode: 'numeric' });
    var step2 = S.phone;
    return h('div', { class: 'card' }, h('h1', { text: t('Your driver registration') }),
      step2 ? [h('p', { class: 'muted', text: '+91 ' + step2 }), h('label', { text: t('Verification code') }), code, fb(),
        h('button', { id: 'verify', text: t('Sign in'), onclick: function () {
          S.busy = true; api('POST', '/api/auth/verify-otp', { phone: S.phone, otp: code.value.trim(), role: 'DRIVER' }).then(function (r) {
            S.busy = false;
            if (!r.ok || !r.data.token) { S.good = false; S.feedback = r.data.error || t('Could not save. Check your details and try again.'); render(); return; }
            S.token = r.data.token; S.driverId = (r.data.user && r.data.user.id) || (r.data.profile && r.data.profile.id);
            try { sessionStorage.setItem('vaayu_reg_token', S.token); sessionStorage.setItem('vaayu_reg_id', S.driverId); } catch (e) {}
            S.feedback = null; start();
          }).catch(netFail);
        } })]
        : [h('label', { text: t('Phone number') }), phone, fb(),
          h('button', { id: 'send', text: t('Send code'), onclick: function () {
            var p = phone.value.replace(/\D/g, '').slice(-10);
            api('POST', '/api/auth/send-otp', { phone: p, role: 'DRIVER' }).then(function (r) {
              if (!r.ok) { S.good = false; S.feedback = r.data.error || t('Could not save. Check your details and try again.'); render(); return; }
              S.phone = p; S.feedback = null; render();
            }).catch(netFail);
          } })]);
  }

  // ---- load what is missing, then walk the steps ----
  function start() {
    S.stage = 'loading'; render();
    Promise.all([api('GET', '/api/documents?driver_id=' + encodeURIComponent(S.driverId)), api('GET', '/api/documents/consent?driver_id=' + encodeURIComponent(S.driverId)), api('GET', '/api/driver/messages?driver_id=' + encodeURIComponent(S.driverId))]).then(function (rs) {
      if (rs[0].status === 401) { signOut(); return; }
      var cl = ((rs[0].data.kyc_summary || {}).checklist) || {};
      var groupOf = { PROFILE_PHOTO: 'selfie', AADHAAR: 'aadhaar', PAN: 'pan', BANK_PASSBOOK: 'bank', DRIVING_LICENSE: 'license', RC: 'rc', PUC: 'puc', INSURANCE: 'insurance', VEHICLE_PHOTO: 'vehicle' };
      var all = ORDER.map(function (o) { var e = cl[groupOf[o[0]]] || {}; return { type: o[0], required: o[1], verified: e.status === 'VERIFIED' || e.verified === true }; });
      S.total = all.length; S.todo = all.filter(function (x) { return !x.verified; }); S.index = 0;
      S.details = (rs[2].data && rs[2].data.details) || {};
      if (!(rs[1].data && rs[1].data.consent)) { S.stage = 'consent'; render(); say(D.EN.consent); }
      else afterConsent();
    }).catch(netFail);
  }
  function afterConsent() {
    if (!S.details.fullName || !S.details.currentAddress) { S.stage = 'profile'; S.feedback = null; render(); say(D.EN.profile); } else nextDoc();
  }
  function nextDoc() {
    while (S.index < S.todo.length && S.todo[S.index].type === 'BANK_PASSBOOK' && S.details.bank) S.index++;
    S.feedback = null;
    if (S.index >= S.todo.length) { S.stage = 'done'; render(); say('All your documents are in. We will tell you as soon as you are approved.'); return; }
    S.stage = 'doc'; render(); say(D.EN[S.todo[S.index].type]);
  }

  function consentView() {
    return h('div', { class: 'card' }, h('h1', { text: t('Before we start') }), h('p', { text: t(D.EN.consent) }), fb(),
      h('button', { class: 'link', type: 'button', text: t('Say it again'), onclick: repeat }),
      h('button', { id: 'agree', text: t('I agree'), onclick: function () {
        api('POST', '/api/documents/consent', { driver_id: S.driverId, agreed: true, version: 'v1', language: S.lang, channel: 'WEB' }).then(function (r) {
          if (!r.ok) { S.good = false; S.feedback = t('Could not save. Check your details and try again.'); render(); return; }
          afterConsent();
        }).catch(netFail);
      } }));
  }
  function profileView() {
    return h('div', { class: 'card' }, h('h1', { text: t('About you') }), h('p', { text: t(D.EN.profile) }),
      field('f_name', 'Full name'), field('f_addr', 'Current address (house, street, area)'), field('f_city', 'City'), field('f_pin', 'Pincode', 'text', 6), fb(),
      h('button', { class: 'link', type: 'button', text: t('Say it again'), onclick: repeat }),
      h('button', { id: 'save_profile', text: t('Continue'), onclick: function () {
        api('POST', '/api/documents/personal-details', { driver_id: S.driverId, full_name: val('f_name'), current_address: { line: val('f_addr'), city: val('f_city'), pincode: val('f_pin') } }).then(function (r) {
          if (!r.ok) { S.good = false; S.feedback = r.data.error || t('Could not save. Check your details and try again.'); render(); return; }
          S.details.fullName = val('f_name'); S.details.currentAddress = true; nextDoc();
        }).catch(netFail);
      } }));
  }
  function bankView() {
    return h('div', { class: 'card' }, h('h1', { text: t('Bank details') }), h('p', { text: t(D.EN.bank) }),
      field('f_holder', 'Account holder name'), field('f_ifsc', 'IFSC code', 'text', 11), field('f_acc', 'Account number', 'text', 18), fb(),
      h('button', { id: 'save_bank', text: t('Save'), onclick: function () {
        api('POST', '/api/documents/personal-details', { driver_id: S.driverId, bank: { holderName: val('f_holder'), ifsc: val('f_ifsc'), accountNumber: val('f_acc') } }).then(function (r) {
          if (!r.ok) { S.good = false; S.feedback = r.data.error || t('Could not save. Check your details and try again.'); render(); return; }
          S.details.bank = true; S.index++; nextDoc();
        }).catch(netFail);
      } }),
      h('button', { class: 'link', type: 'button', text: t('Take a photo of the passbook instead'), onclick: function () { S.stage = 'doc'; S.feedback = null; render(); say(D.EN.BANK_PASSBOOK); } }));
  }

  // The photo is shrunk in the browser first so a slow connection still works.
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1600, k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.88));
      };
      img.onerror = function () { reject(new Error('image')); }; img.src = url;
    });
  }
  function upload(file) {
    var item = S.todo[S.index]; S.busy = true; S.feedback = null; render(); say('Checking your photo.');
    shrink(file).then(function (data) {
      return api('POST', '/api/documents/upload', { driver_id: S.driverId, doc_type: item.type, document_type: item.type, image_data: data });
    }).then(function (r) {
      S.busy = false;
      var v = r.data.verification || {}, decision = String(v.decision || r.data.status || '');
      if (r.ok) {
        var verified = decision === 'VERIFIED' || decision === 'AI_APPROVED';
        S.good = true; S.feedback = t(verified ? 'Verified. Thank you.' : 'Received. We will check it and tell you.'); render(); say(verified ? 'Verified. Thank you.' : 'Received. We will check it and tell you.');
        setTimeout(function () { S.index++; nextDoc(); }, 1200); return;
      }
      S.tries[item.type] = (S.tries[item.type] || 0) + 1;
      S.good = false; S.feedback = (r.data.messages && r.data.messages[0]) || 'This photo could not be used. Please try again.'; render(); say(S.feedback);
    }).catch(netFail);
  }
  function docView() {
    var item = S.todo[S.index], file = h('input', { type: 'file', accept: 'image/*', id: 'file' });
    if (item.type === 'PROFILE_PHOTO') file.setAttribute('capture', 'user'); else file.setAttribute('capture', 'environment');
    file.addEventListener('change', function () { if (file.files && file.files[0]) upload(file.files[0]); });
    return h('div', { class: 'card' }, progress(), h('h1', { text: t(D.TITLES[item.type]) }), h('p', { text: t(D.EN[item.type]) }),
      S.busy ? h('p', { class: 'muted', text: t('Checking your photo...') }) : fb(),
      (S.tries[item.type] || 0) >= 3 ? h('p', { class: 'muted', text: t('Still not working? A person can help you on WhatsApp.') }) : null,
      h('button', { class: 'link', type: 'button', text: t('Say it again'), onclick: repeat }),
      file,
      h('button', { id: 'take', disabled: S.busy ? 'disabled' : null, text: S.feedback && !S.good ? t('Try again') : t('Take photo'), onclick: function () { file.value = ''; file.click(); } }),
      item.type === 'BANK_PASSBOOK' ? h('button', { class: 'alt', id: 'type_bank', text: t('Type bank details instead'), onclick: function () { S.stage = 'bank'; S.feedback = null; render(); say(D.EN.bank); } }) : null,
      item.required ? null : h('button', { class: 'alt', id: 'skip', text: t('Skip for now'), onclick: function () { S.index++; nextDoc(); } }));
  }
  function doneView() { return h('div', { class: 'card' }, h('h1', { text: '✓' }), h('p', { text: t('All your documents are in. We will tell you as soon as you are approved.') })); }
  function signOut() { S.token = null; S.driverId = null; S.stage = 'login'; S.phone = ''; try { sessionStorage.clear(); } catch (e) {} render(); }

  function render() {
    while (app.firstChild) app.removeChild(app.firstChild);
    var v = S.stage === 'login' ? loginView() : S.stage === 'loading' ? h('div', { class: 'card', text: '...' }) : S.stage === 'consent' ? consentView() : S.stage === 'profile' ? profileView() : S.stage === 'bank' ? bankView() : S.stage === 'doc' ? docView() : doneView();
    app.appendChild(v);
  }
  refreshMute();
  if (S.token && S.driverId) start(); else render();
})();
