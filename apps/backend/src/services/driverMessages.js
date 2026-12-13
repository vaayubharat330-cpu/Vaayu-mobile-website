'use strict';
// What a driver is told at each step of joining, in English, Hindi and Telugu. Messages go to an outbox first;
// a sender for in-app, SMS or WhatsApp reads the outbox, so the wording and the timing live in one place and no
// provider account is needed to build or test the flow.

const TEMPLATES = Object.freeze({
  APPLICATION_STARTED: {
    en: 'Welcome to Vaayu. Please upload your documents in the app. It takes about five minutes.',
    hi: 'वायु में आपका स्वागत है। कृपया ऐप में अपने दस्तावेज़ अपलोड करें। इसमें लगभग पाँच मिनट लगते हैं।',
    te: 'వాయులో మీకు స్వాగతం. దయచేసి యాప్‌లో మీ పత్రాలను అప్‌లోడ్ చేయండి. దీనికి సుమారు ఐదు నిమిషాలు పడుతుంది.',
  },
  DOCUMENT_VERIFIED: {
    en: 'Your {document} is verified. Thank you.',
    hi: 'आपका {document} सत्यापित हो गया है। धन्यवाद।',
    te: 'మీ {document} ధృవీకరించబడింది. ధన్యవాదాలు.',
  },
  DOCUMENT_RETAKE: {
    en: 'Your {document} could not be used: {reason} Please upload it again.',
    hi: 'आपका {document} इस्तेमाल नहीं हो सका: {reason} कृपया इसे फिर से अपलोड करें।',
    te: 'మీ {document} ఉపయోగించలేకపోయాము: {reason} దయచేసి మళ్ళీ అప్‌లోడ్ చేయండి.',
  },
  DOCUMENTS_COMPLETE: {
    en: 'All your documents are verified. We are now doing the police verification. We will tell you when it is done.',
    hi: 'आपके सभी दस्तावेज़ सत्यापित हो गए हैं। अब हम पुलिस वेरिफ़िकेशन कर रहे हैं। पूरा होते ही आपको बताएँगे।',
    te: 'మీ పత్రాలన్నీ ధృవీకరించబడ్డాయి. ఇప్పుడు పోలీస్ వెరిఫికేషన్ చేస్తున్నాము. పూర్తయ్యాక మీకు చెప్తాము.',
  },
  POLICE_SUBMITTED: {
    en: 'Your police verification has been sent. Reference: {reference}. This can take some days.',
    hi: 'आपका पुलिस वेरिफ़िकेशन भेज दिया गया है। संदर्भ: {reference}। इसमें कुछ दिन लग सकते हैं।',
    te: 'మీ పోలీస్ వెరిఫికేషన్ పంపబడింది. రిఫరెన్స్: {reference}. దీనికి కొన్ని రోజులు పట్టవచ్చు.',
  },
  APPROVED: {
    en: 'You are approved. You can now go online and take trips with Vaayu.',
    hi: 'आप मंज़ूर हो गए हैं। अब आप ऑनलाइन जाकर वायु के साथ ट्रिप ले सकते हैं।',
    te: 'మీరు ఆమోదించబడ్డారు. ఇప్పుడు ఆన్‌లైన్‌కి వెళ్లి వాయుతో ట్రిప్‌లు తీసుకోవచ్చు.',
  },
  NOT_APPROVED: {
    en: 'We are sorry, we could not approve your application. Please contact Vaayu support on WhatsApp if you want to know more.',
    hi: 'क्षमा करें, हम आपका आवेदन मंज़ूर नहीं कर सके। अधिक जानने के लिए कृपया WhatsApp पर वायु सपोर्ट से संपर्क करें।',
    te: 'క్షమించండి, మీ దరఖాస్తును ఆమోదించలేకపోయాము. మరింత తెలుసుకోవడానికి దయచేసి WhatsApp లో వాయు సపోర్ట్‌ను సంప్రదించండి.',
  },
  REMINDER_1: {
    en: 'Your Vaayu application is waiting. Please upload your remaining documents to finish.',
    hi: 'आपका वायु आवेदन इंतज़ार कर रहा है। पूरा करने के लिए बचे हुए दस्तावेज़ अपलोड करें।',
    te: 'మీ వాయు దరఖాస్తు వేచి ఉంది. పూర్తి చేయడానికి మిగిలిన పత్రాలను అప్‌లోడ్ చేయండి.',
  },
  REMINDER_3: {
    en: 'Still want to drive with Vaayu? Your application is not finished. Open the app and tap "Guide me step by step".',
    hi: 'क्या आप अब भी वायु के साथ ड्राइव करना चाहते हैं? आपका आवेदन पूरा नहीं हुआ है। ऐप खोलकर "मुझे एक-एक कदम बताएँ" दबाएँ।',
    te: 'ఇంకా వాయుతో డ్రైవ్ చేయాలనుకుంటున్నారా? మీ దరఖాస్తు పూర్తి కాలేదు. యాప్ తెరిచి "నాకు ఒక్కొక్క అడుగు చెప్పండి" నొక్కండి.',
  },
  REMINDER_7: {
    en: 'Last reminder: your Vaayu application will be closed soon. Upload your documents to keep it open. Need help? Chat with us on WhatsApp.',
    hi: 'आख़िरी याद दिलाना: आपका वायु आवेदन जल्द बंद हो जाएगा। खुला रखने के लिए दस्तावेज़ अपलोड करें। मदद चाहिए? WhatsApp पर बात करें।',
    te: 'చివరి గుర్తు: మీ వాయు దరఖాస్తు త్వరలో మూసివేయబడుతుంది. తెరిచి ఉంచడానికి పత్రాలు అప్‌లోడ్ చేయండి. సహాయం కావాలా? WhatsApp లో మాట్లాడండి.',
  },
});

function render(event, language, vars = {}) {
  const t = TEMPLATES[event];
  if (!t) throw new Error(`Unknown driver message: ${event}`);
  const text = t[language] || t.en;
  return text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined || vars[k] === null ? '' : String(vars[k])));
}

module.exports = { TEMPLATES, render };
