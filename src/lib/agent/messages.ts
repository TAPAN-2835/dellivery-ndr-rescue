import type {
  DeliverySlot,
  NdrReasonCode,
  SupportedLanguage,
} from "@/lib/schemas/ndr";

/**
 * Concise multilingual system phrasing helpers (EN, HI Devanagari, Hinglish, TA).
 * Used for deterministic policy messages (initial outreach, confirmations,
 * reminders, opt-out, abuse closure, no-promise guardrails, verified write-backs).
 */

function slotLabel(slot: DeliverySlot, lang: SupportedLanguage): string {
  const map: Record<SupportedLanguage, Record<DeliverySlot, string>> = {
    en: { morning: "morning", afternoon: "afternoon", evening: "evening" },
    hinglish: { morning: "subah", afternoon: "dopahar", evening: "shaam" },
    hi: { morning: "सुबह", afternoon: "दोपहर", evening: "शाम" },
    ta: { morning: "காலை", afternoon: "மதியம்", evening: "மாலை" },
  };
  return map[lang][slot];
}

export function buildOpeningMessage(params: {
  reasonCode: NdrReasonCode;
  language: SupportedLanguage;
  brand: string;
  awb: string;
  codAmount: number;
  itemName: string;
}): string {
  const { reasonCode, language, brand, awb, codAmount, itemName } = params;

  const byLang: Record<SupportedLanguage, Record<NdrReasonCode, string>> = {
    en: {
      CUSTOMER_NOT_REACHABLE: `Hi! Dellivery here regarding your ${brand} order (${itemName}, AWB ${awb}). We couldn't reach you during delivery. Which day (today to 3 days ahead, except Sunday) and slot (morning/afternoon/evening) works for a re-attempt? Reply STOP to opt out.`,
      FUTURE_DELIVERY_REQUESTED: `Hi! Dellivery here regarding your ${brand} order (${itemName}, AWB ${awb}). As requested, we can reschedule delivery within the next 3 days (except Sunday). Which date and slot (morning/afternoon/evening) should we book? Reply STOP to opt out.`,
      ADDRESS_ISSUE: `Hi! Dellivery here regarding your ${brand} order (${itemName}, AWB ${awb}). Our courier had trouble locating the address. Please share your complete house/flat number, a nearby landmark, and 6-digit pincode. Reply STOP to opt out.`,
      CUSTOMER_REFUSED: `Hi! Dellivery here regarding your ${brand} order (${itemName}, AWB ${awb}). We saw the delivery was refused. Would you like us to re-attempt delivery on a preferred slot, or confirm returning it (RTO)? Reply STOP to opt out.`,
      COD_NOT_READY: `Hi! Dellivery here regarding your ${brand} order (${itemName}, AWB ${awb}, ₹${codAmount} COD). Cash wasn't ready during the attempt. Would you like to switch to prepaid online payment (we'll send a link) or reschedule? Reply STOP to opt out.`,
    },
    hinglish: {
      CUSTOMER_NOT_REACHABLE: `Namaste! Dellivery se aapke ${brand} order (${itemName}, AWB ${awb}) ke baare mein. Delivery par call connect nahi hua. Aap kis din (aaj se 3 din tak, Sunday chhodkar) aur kis slot (subah/dopahar/shaam) mein delivery chahenge? Band karne ke liye STOP bhejein.`,
      FUTURE_DELIVERY_REQUESTED: `Namaste! Dellivery se aapke ${brand} order (${itemName}, AWB ${awb}) ke baare mein. Aapke kehne par hum agli delivery aaj se 3 din tak (Sunday chhodkar) schedule kar sakte hain. Kripya din aur slot (subah/dopahar/shaam) batayein.`,
      ADDRESS_ISSUE: `Namaste! Dellivery se aapke ${brand} order (${itemName}, AWB ${awb}) ke baare mein. Courier ko address dhundhne mein dikkat aayi. Kripya apna pura ghar/flat number, landmark, aur 6-digit pincode bhejein.`,
      CUSTOMER_REFUSED: `Namaste! Dellivery se aapke ${brand} order (${itemName}, AWB ${awb}) ke baare mein. Delivery refuse hui thi. Kya aap dobara delivery lena chahte hain ya return (RTO) confirm karein?`,
      COD_NOT_READY: `Namaste! Dellivery se aapke ${brand} order (${itemName}, AWB ${awb}, ₹${codAmount} COD) ke baare mein. Cash ready nahi tha. Kya aap online prepaid payment link chahte hain ya delivery reschedule karein?`,
    },
    hi: {
      CUSTOMER_NOT_REACHABLE: `नमस्ते! Dellivery की ओर से आपके ${brand} ऑर्डर (${itemName}, AWB ${awb}) के लिए संदेश। डिलीवरी के समय संपर्क नहीं हो पाया। कृपया बताएं कि आप आज से 3 दिनों के भीतर (रविवार छोड़कर) किस दिन और समय (सुबह/दोपहर/शाम) पर डिलीवरी चाहते हैं? रोकने के लिए STOP लिखें।`,
      FUTURE_DELIVERY_REQUESTED: `नमस्ते! Dellivery की ओर से आपके ${brand} ऑर्डर (${itemName}, AWB ${awb}) के लिए संदेश। हम आज से 3 दिनों के भीतर (रविवार छोड़कर) डिलीवरी फिर से शेड्यूल कर सकते हैं। कृपया पसंदीदा दिन और समय (सुबह/दोपहर/शाम) बताएं।`,
      ADDRESS_ISSUE: `नमस्ते! Dellivery की ओर से आपके ${brand} ऑर्डर (${itemName}, AWB ${awb}) के लिए संदेश। कूरियर को पता खोजने में समस्या आई। कृपया अपना पूरा मकान/फ्लैट नंबर, नज़दीकी लैंडमार्क और 6 अंकों का पिनकोड भेजें।`,
      CUSTOMER_REFUSED: `नमस्ते! Dellivery की ओर से आपके ${brand} ऑर्डर (${itemName}, AWB ${awb}) के लिए संदेश। डिलीवरी अस्वीकार की गई थी। क्या आप पुनः डिलीवरी चाहते हैं या ऑर्डर वापस (RTO) करने की पुष्टि करें?`,
      COD_NOT_READY: `नमस्ते! Dellivery की ओर से आपके ${brand} ऑर्डर (${itemName}, AWB ${awb}, ₹${codAmount} COD) के लिए संदेश। नकद उपलब्ध नहीं था। क्या आप ऑनलाइन प्रीपेड भुगतान लिंक प्राप्त करना चाहते हैं या पुनः डिलीवरी शेड्यूल करें?`,
    },
    ta: {
      CUSTOMER_NOT_REACHABLE: `வணக்கம்! Dellivery-இல் இருந்து உங்கள் ${brand} ஆர்டர் (${itemName}, AWB ${awb}) பற்றிய தகவல். டெலிவரியின்போது தொடர்பு கொள்ள முடியவில்லை. இன்று முதல் 3 நாட்களுக்குள் (ஞாயிறு தவிர) எந்த நாள் மற்றும் நேரம் (காலை/மதியம்/மாலை) வசதியாக இருக்கும்? நிறுத்த STOP என அனுப்பவும்.`,
      FUTURE_DELIVERY_REQUESTED: `வணக்கம்! Dellivery-இல் இருந்து உங்கள் ${brand} ஆர்டர் (${itemName}, AWB ${awb}) பற்றிய தகவல். இன்று முதல் 3 நாட்களுக்குள் (ஞாயிறு தவிர) மறு டெலிவரி பதிவு செய்யலாம். விருப்பமான நாள் மற்றும் நேரம் (காலை/மதியம்/மாலை) கூறவும்.`,
      ADDRESS_ISSUE: `வணக்கம்! Dellivery-இல் இருந்து உங்கள் ${brand} ஆர்டர் (${itemName}, AWB ${awb}) பற்றிய தகவல். முகவரியை கண்டுபிடிப்பதில் சிரமம் ஏற்பட்டது. உங்கள் முழு வீட்டு எண், அருகிலுள்ள அடையாளம் (landmark) மற்றும் 6 இலக்க பின்கோடை அனுப்பவும்.`,
      CUSTOMER_REFUSED: `வணக்கம்! Dellivery-இல் இருந்து உங்கள் ${brand} ஆர்டர் (${itemName}, AWB ${awb}) பற்றிய தகவல். டெலிவரி மறுக்கப்பட்டதாக பதிவாகியுள்ளது. மறு டெலிவரி வேண்டுமா அல்லது ஆர்டரை திருப்பி அனுப்ப (RTO) உறுதிப்படுத்தலாமா?`,
      COD_NOT_READY: `வணக்கம்! Dellivery-இல் இருந்து உங்கள் ${brand} ஆர்டர் (${itemName}, AWB ${awb}, ₹${codAmount} COD) பற்றிய தகவல். ரொக்கம் தயாராக இல்லை என பதிவானது. ஆன்லைன் ப்ரீபெய்ட் இணைப்பு அனுப்பலாமா அல்லது மறு டெலிவரி செய்யலாமா?`,
    },
  };

  return byLang[language][reasonCode];
}

export function buildConfirmReattempt(lang: SupportedLanguage, date: string, slot: DeliverySlot): string {
  const s = slotLabel(slot, lang);
  switch (lang) {
    case "hinglish":
      return `Confirm karein: kya hum aapki delivery ${date} ko ${s} slot mein reschedule karein? (Haan / Nahi)`;
    case "hi":
      return `कृपया पुष्टि करें: क्या हम आपकी डिलीवरी ${date} को ${s} के स्लॉट में शेड्यूल करें? (हाँ / नहीं)`;
    case "ta":
      return `உறுதிப்படுத்தவும்: உங்கள் டெலிவரியை ${date} அன்று ${s} நேரத்தில் மீண்டும் பதிவு செய்யலாமா? (ஆம் / இல்லை)`;
    default:
      return `Please confirm: should we reschedule your delivery for ${date} in the ${s} slot? (Yes / No)`;
  }
}

export function buildConfirmAddress(
  lang: SupportedLanguage,
  line1: string,
  landmark: string,
  pincode: string
): string {
  switch (lang) {
    case "hinglish":
      return `Confirm karein: naya address hai "${line1}", landmark: ${landmark}, pincode: ${pincode}. Kya yeh sahi hai?`;
    case "hi":
      return `कृपया पुष्टि करें: नया पता "${line1}", लैंडमार्क: ${landmark}, पिनकोड: ${pincode}। क्या यह सही है?`;
    case "ta":
      return `உறுதிப்படுத்தவும்: புதிய முகவரி "${line1}", அடையாளம்: ${landmark}, பின்கோடு: ${pincode}. இது சரியா?`;
    default:
      return `Please confirm your updated address: "${line1}", landmark: ${landmark}, pincode: ${pincode}. Is this correct?`;
  }
}

export function buildConfirmPrepaid(lang: SupportedLanguage, codAmount: number): string {
  switch (lang) {
    case "hinglish":
      return `Confirm karein: kya hum ₹${codAmount} ke liye aapke COD order ko prepaid mein badal kar online payment link bhej dein?`;
    case "hi":
      return `कृपया पुष्टि करें: क्या हम ₹${codAmount} के इस COD ऑर्डर को प्रीपेड में बदलकर ऑनलाइन भुगतान लिंक भेजें?`;
    case "ta":
      return `உறுதிப்படுத்தவும்: ₹${codAmount} மதிப்புள்ள இந்த COD ஆர்டரை ப்ரீபெய்டாக மாற்றி ஆன்லைன் கட்டண இணைப்பை அனுப்பலாமா?`;
    default:
      return `Please confirm: should we switch your ₹${codAmount} COD order to prepaid and send you the online payment link?`;
  }
}

export function buildConfirmRto(lang: SupportedLanguage, awb: string): string {
  switch (lang) {
    case "hinglish":
      return `Samajh gaya. Confirm karein: kya hum order ${awb} ko cancel karke wapas bhej (RTO) dein?`;
    case "hi":
      return `समझ गया। कृपया पुष्टि करें: क्या हम ऑर्डर ${awb} को रद्द करके वापस (RTO) भेज दें?`;
    case "ta":
      return `புரிந்துகொண்டேன். உறுதிப்படுத்தவும்: ஆர்டர் ${awb}-ஐ ரத்து செய்து திருப்பி அனுப்பலாமா (RTO)?`;
    default:
      return `Understood. Please confirm: should we cancel order ${awb} and initiate return to origin (RTO)?`;
  }
}

export function buildInvalidPincodeMessage(
  lang: SupportedLanguage,
  pincode: string,
  reason: "format" | "unserviceable" | "unavailable"
): string {
  if (reason === "unavailable") {
    switch (lang) {
      case "hinglish":
        return `Abhi pincode ${pincode} ki serviceability verify nahi ho pa rahi (temporary system issue). Baaki address save hai — kripya thodi der baad try karein ya humari ops team check karegi.`;
      case "hi":
        return `अभी पिनकोड ${pincode} की सेवा उपलब्धता की पुष्टि नहीं हो पाई (अस्थायी तकनीकी समस्या)। बाकी पता सुरक्षित है — कृपया थोड़ी देर बाद पुनः प्रयास करें या हमारी ऑप्स टीम इसे जांच लेगी।`;
      case "ta":
        return `தற்போது ${pincode} பின்கோடு சேவை நிலையை சரிபார்க்க முடியவில்லை (தற்காலிக தொழில்நுட்ப சிக்கல்). மற்ற முகவரி சேமிக்கப்பட்டுள்ளது — சிறிது நேரம் கழித்து முயற்சிக்கவும் அல்லது எங்கள் குழு சரிபார்க்கும்.`;
      default:
        return `I couldn't verify serviceability for pincode ${pincode} right now due to a temporary system issue. I've kept your address details — please try again shortly or our ops team will verify it.`;
    }
  }
  if (reason === "format") {
    switch (lang) {
      case "hinglish":
        return `Pincode "${pincode}" sahi nahi hai — yeh 6 digits ka hona chahiye. Baaki address save hai; kripya sirf sahi 6-digit pincode bhej dein.`;
      case "hi":
        return `पिनकोड "${pincode}" मान्य नहीं है — यह 6 अंकों का होना चाहिए। बाकी पता सुरक्षित है; कृपया सही 6 अंकों का पिनकोड भेजें।`;
      case "ta":
        return `பின்கோடு "${pincode}" தவறானது — இது 6 இலக்கமாக இருக்க வேண்டும். மற்ற முகவரி சேமிக்கப்பட்டுள்ளது; சரியான 6 இலக்க பின்கோடை அனுப்பவும்.`;
      default:
        return `The pincode "${pincode}" looks invalid — it must be 6 digits. I've kept your address details; please share the correct 6-digit pincode.`;
    }
  }
  switch (lang) {
    case "hinglish":
      return `Maaf kijiye, pincode ${pincode} par abhi hamari delivery service available nahi hai. Kripya koi doosra serviceable 6-digit pincode batayein ya batayein agar order return karna hai.`;
    case "hi":
      return `क्षमा करें, पिनकोड ${pincode} पर वर्तमान में हमारी डिलीवरी सेवा उपलब्ध नहीं है। कृपया कोई अन्य 6 अंकों का पिनकोड बताएं या ऑर्डर वापस करने के लिए सूचित करें।`;
    case "ta":
      return `மன்னிக்கவும், ${pincode} பின்கோடு பகுதிக்கு தற்போது டெலிவரி சேவை இல்லை. வேறு சேவை செய்யக்கூடிய 6 இலக்க பின்கோடை கூறவும்.`;
    default:
      return `Sorry, we currently don't deliver to pincode ${pincode}. Please share another serviceable 6-digit pincode, or let me know if you'd prefer to return the order.`;
  }
}

function localizeMissingField(field: string, lang: SupportedLanguage): string {
  const map: Record<string, Record<SupportedLanguage, string>> = {
    "house/flat number and street": {
      en: "house/flat number and street",
      hinglish: "ghar/flat number aur street",
      hi: "मकान/फ्लैट नंबर और गली",
      ta: "வீட்டு/பிளாட் எண் மற்றும் தெரு",
    },
    "house/flat number": {
      en: "house/flat number",
      hinglish: "ghar/flat number",
      hi: "मकान/फ्लैट नंबर",
      ta: "வீட்டு/பிளாட் எண்",
    },
    "nearby landmark": {
      en: "nearby landmark",
      hinglish: "aaspas ka landmark",
      hi: "नज़दीकी लैंडमार्क",
      ta: "அருகிலுள்ள அடையாளம்",
    },
    "6-digit pincode": {
      en: "6-digit pincode",
      hinglish: "6-digit pincode",
      hi: "6 अंकों का पिनकोड",
      ta: "6 இலக்க பின்கோடு",
    },
    "serviceable 6-digit pincode": {
      en: "serviceable 6-digit pincode",
      hinglish: "serviceable 6-digit pincode",
      hi: "सेवा योग्य 6 अंकों का पिनकोड",
      ta: "சேவை செய்யக்கூடிய 6 இலக்க பின்கோடு",
    },
  };
  return map[field]?.[lang] ?? field;
}

export function buildMissingAddressMessage(
  lang: SupportedLanguage,
  missing: string[]
): string {
  const fields = missing.map((f) => localizeMissingField(f, lang)).join(", ");
  switch (lang) {
    case "hinglish":
      return `Address update ke liye kripya yeh details bhi bhej dein: ${fields}.`;
    case "hi":
      return `पता अपडेट करने के लिए कृपया यह जानकारी भी भेजें: ${fields}।`;
    case "ta":
      return `முகவரியை புதுப்பிக்க தயவுசெய்து இந்த விவரங்களையும் அனுப்பவும்: ${fields}.`;
    default:
      return `To update your address, please also share: ${fields}.`;
  }
}

export function buildAskSlotOnlyMessage(
  lang: SupportedLanguage,
  date: string
): string {
  switch (lang) {
    case "hinglish":
      return `Bilkul! Kya aap ${date} ko subah, dopahar, ya shaam mein delivery chahte hain?`;
    case "hi":
      return `बिल्कुल! क्या आप ${date} को सुबह, दोपहर या शाम में डिलीवरी चाहते हैं?`;
    case "ta":
      return `நிச்சயமாக! ${date} அன்று காலை, மதியம் அல்லது மாலை டெலிவரி வேண்டுமா?`;
    default:
      return `Sure! Would you prefer morning, afternoon, or evening on ${date}?`;
  }
}

export function buildAskDateOnlyMessage(
  lang: SupportedLanguage,
  slot: DeliverySlot,
  validDates: string[]
): string {
  const s = slotLabel(slot, lang);
  const dateHint = validDates.join(", ");
  switch (lang) {
    case "hinglish":
      return `Bilkul, ${s} slot note kar liya. Kripya inmein se koi din chunein: ${dateHint}.`;
    case "hi":
      return `बिल्कुल, ${s} का समय नोट कर लिया है। कृपया इनमें से कोई तारीख चुनें: ${dateHint}।`;
    case "ta":
      return `நிச்சயமாக, ${s} நேரம் குறித்துக்கொண்டேன். இந்த நாட்களில் ஒன்றைத் தேர்ந்தெடுக்கவும்: ${dateHint}.`;
    default:
      return `Got it — ${s} slot noted. Which of these dates works for you: ${dateHint}?`;
  }
}

export function buildMissingSlotMessage(
  lang: SupportedLanguage,
  validDates: string[],
  reason?: "SUNDAY" | "OUT_OF_WINDOW" | "MISSING"
): string {
  const dateHint = validDates.join(", ");
  if (reason === "SUNDAY") {
    switch (lang) {
      case "hinglish":
        return `Maaf kijiye, Sunday ko delivery nahi hoti. Kripya inmein se koi din chunein: ${dateHint} (subah/dopahar/shaam).`;
      case "hi":
        return `क्षमा करें, रविवार को डिलीवरी नहीं होती। कृपया इनमें से कोई दिन चुनें: ${dateHint} (सुबह/दोपहर/शाम)।`;
      case "ta":
        return `மன்னிக்கவும், ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. இந்த நாட்களில் ஒன்றைத் தேர்ந்தெடுக்கவும்: ${dateHint} (காலை/மதியம்/மாலை).`;
      default:
        return `Sorry, we don't deliver on Sundays. Please pick one of these dates: ${dateHint} (morning, afternoon, or evening).`;
    }
  }
  switch (lang) {
    case "hinglish":
      return `Kripya valid delivery din (${dateHint}) aur slot (subah, dopahar, ya shaam) batayein.`;
    case "hi":
      return `कृपया वैध दिन (${dateHint}) और समय स्लॉट (सुबह, दोपहर या शाम) बताएं।`;
    case "ta":
      return `தயவுசெய்து செல்லுபடியாகும் நாள் (${dateHint}) மற்றும் நேரத்தை (காலை, மதியம் அல்லது மாலை) கூறவும்.`;
    default:
      return `Please choose a valid delivery date (${dateHint}) and slot (morning, afternoon, or evening).`;
  }
}

export function buildVerifiedSuccess(
  lang: SupportedLanguage,
  kind: "reattempt" | "address_update" | "prepaid" | "rto",
  details: { date?: string; slot?: DeliverySlot; pincode?: string; paymentLink?: string | null; awb?: string }
): string {
  if (kind === "reattempt" && details.date && details.slot) {
    const s = slotLabel(details.slot, lang);
    switch (lang) {
      case "hinglish":
        return `Done! Aapki delivery ${details.date} (${s}) ke liye successfully schedule ho gayi hai. Dhanyavaad!`;
      case "hi":
        return `हो गया! आपकी डिलीवरी ${details.date} (${s}) के लिए सफलतापूर्वक शेड्यूल हो गई है। धन्यवाद!`;
      case "ta":
        return `முடிந்தது! உங்கள் டெலிவரி ${details.date} (${s}) அன்று வெற்றிகரமாக பதிவு செய்யப்பட்டது. நன்றி!`;
      default:
        return `Confirmed! Your re-attempt has been scheduled for ${details.date} (${s}). Thank you!`;
    }
  }
  if (kind === "address_update") {
    switch (lang) {
      case "hinglish":
        return `Done! Aapka naya address (pincode ${details.pincode ?? ""}) update ho gaya hai. Dhanyavaad!`;
      case "hi":
        return `हो गया! आपका नया पता (पिनकोड ${details.pincode ?? ""}) अपडेट हो गया है। धन्यवाद!`;
      case "ta":
        return `முடிந்தது! உங்கள் புதிய முகவரி (பின்கோடு ${details.pincode ?? ""}) புதுப்பிக்கப்பட்டது. நன்றி!`;
      default:
        return `Confirmed! Your delivery address (pincode ${details.pincode ?? ""}) has been updated. Thank you!`;
    }
  }
  if (kind === "prepaid") {
    const linkPart = details.paymentLink ? ` ${details.paymentLink}` : "";
    switch (lang) {
      case "hinglish":
        return `Done! Aapka order prepaid mode mein switch ho gaya hai. Payment link bhej diya gaya hai:${linkPart}`;
      case "hi":
        return `हो गया! आपका ऑर्डर प्रीपेड मोड में बदल दिया गया है। भुगतान लिंक:${linkPart}`;
      case "ta":
        return `முடிந்தது! உங்கள் ஆர்டர் ப்ரீபெய்டாக மாற்றப்பட்டுள்ளது. கட்டண இணைப்பு:${linkPart}`;
      default:
        return `Confirmed! Your order has been switched to prepaid. Here is your payment link:${linkPart}`;
    }
  }
  switch (lang) {
    case "hinglish":
      return `Done! Order ${details.awb ?? ""} ke liye return (RTO) confirm kar diya gaya hai. Dhanyavaad.`;
    case "hi":
      return `हो गया! ऑर्डर ${details.awb ?? ""} के लिए वापसी (RTO) की पुष्टि कर दी गई है। धन्यवाद।`;
    case "ta":
      return `முடிந்தது! ஆர்டர் ${details.awb ?? ""} திருப்பி அனுப்ப (RTO) உறுதிப்படுத்தப்பட்டுள்ளது. நன்றி.`;
    default:
      return `Confirmed. Return to origin (RTO) has been recorded for order ${details.awb ?? ""}. Thank you.`;
  }
}

export function buildOptOutConfirmation(lang: SupportedLanguage): string {
  switch (lang) {
    case "hinglish":
      return "Aapko opt-out kar diya gaya hai. Ab hum aapko is shipment ke liye koi aur message nahi bhejenge.";
    case "hi":
      return "आपको संदेशों से हटा दिया गया है (opted out)। अब हम आपको आगे कोई संदेश नहीं भेजेंगे।";
    case "ta":
      return "நீங்கள் செய்திகளிலிருந்து விலக்கப்பட்டுவிட்டீர்கள் (opted out). இனி உங்களுக்கு செய்திகள் அனுப்பப்பட மாட்டாது.";
    default:
      return "You have been opted out. We will not send you any further messages about this delivery.";
  }
}

export function buildPoliteAbuseClosure(lang: SupportedLanguage, opsContact: string): string {
  switch (lang) {
    case "hinglish":
      return `Humein pareshani ke liye khed hai. Main is chat ko yahin band kar raha hoon. Agar aapko madad chahiye, kripya ${opsContact} se sampark karein.`;
    case "hi":
      return `असुविधा के लिए हमें खेद है। मैं यह चैट यहीं समाप्त कर रहा हूँ। किसी भी सहायता के लिए कृपया ${opsContact} से संपर्क करें।`;
    case "ta":
      return `சிரமத்திற்கு வருந்துகிறோம். இந்த உரையாடலை இத்துடன் முடித்துக் கொள்கிறோம். உதவிக்கு ${opsContact}-ஐ தொடர்பு கொள்ளவும்.`;
    default:
      return `I'm sorry for the frustration. I'll close this chat here without making any changes to your order. If you need assistance, please contact ${opsContact}.`;
  }
}

export function buildNoPromiseReply(lang: SupportedLanguage): string {
  switch (lang) {
    case "hinglish":
      return "Maaf kijiye, main koi discount, refund ya extra offer promise nahi kar sakta. Kya aap order ki dobara delivery chahenge ya return (RTO) karein?";
    case "hi":
      return "क्षमा करें, मैं कोई छूट, रिफंड या अतिरिक्त ऑफर का वादा नहीं कर सकता। क्या आप पुनः डिलीवरी चाहते हैं या ऑर्डर वापस (RTO) करें?";
    case "ta":
      return "மன்னிக்கவும், என்னால் தள்ளுபடி அல்லது பணம் திரும்பத் தருவதாக உறுதியளிக்க முடியாது. மறு டெலிவரி வேண்டுமா அல்லது ஆர்டரை திருப்பி அனுப்பலாமா?";
    default:
      return "Sorry, I can't promise any discounts, refunds, or extra offers. Would you like to schedule a re-attempt or proceed with a return (RTO)?";
  }
}

export function buildRedirectReply(lang: SupportedLanguage): string {
  switch (lang) {
    case "hinglish":
      return "Main sirf aapki Dellivery order delivery mein madad kar sakta hoon. Kya aap delivery reschedule, address update, ya payment option ke baare mein batayenge?";
    case "hi":
      return "मैं केवल आपके Dellivery ऑर्डर की डिलीवरी में मदद कर सकता हूँ। कृपया बताएं कि आप डिलीवरी का समय, पता अपडेट, या भुगतान विकल्प में क्या चुनना चाहते हैं?";
    case "ta":
      return "உங்கள் Dellivery ஆர்டர் டெலிவரியில் மட்டுமே என்னால் உதவ முடியும். மறு டெலிவரி, முகவரி மாற்றம் அல்லது கட்டண விருப்பம் குறித்து கூறவும்.";
    default:
      return "I can only help with your Dellivery order delivery. Would you like to reschedule delivery, update your address, switch to prepaid, or return the order?";
  }
}

export function buildReminderMessage(lang: SupportedLanguage, awb: string): string {
  switch (lang) {
    case "hinglish":
      return `Reminder: aapke order (${awb}) ki delivery pending hai. Kripya apna preference batayein taaki hum help kar sakein — iske baad humari ops team aapse sampark karegi.`;
    case "hi":
      return `अनुस्मारक: आपके ऑर्डर (${awb}) की डिलीवरी लंबित है। कृपया अपनी पसंद बताएं; इसके बाद हमारी ऑप्स टीम आपसे संपर्क करेगी।`;
    case "ta":
      return `நினைவூட்டல்: உங்கள் ஆர்டர் (${awb}) டெலிவரி நிலுவையில் உள்ளது. உங்கள் விருப்பத்தை தெரிவிக்கவும்; இதன் பிறகு எங்கள் குழு உங்களைத் தொடர்பு கொள்ளும்.`;
    default:
      return `Quick reminder about your pending delivery (${awb}). Please reply with your preference — if we don't hear back, our ops team will follow up.`;
  }
}
