export function parseAddress(text: string) {
  const match = text
    .replace(/,\s*[^,]*\d{5,6}\s*$/u, "")
    .match(
      /((?:(?:flat|house|plot|मकान|घर|வீடு|வீட்டு எண்)\s+\d+|[a-z]-\d+).+),\s*([^,]+)\s*$/i,
    );
  if (!match) return;
  const landmark = match[2]
    .replace(/^(near|landmark)\s+|\s+(ke paas|के पास|அருகில்)$/gi, "")
    .trim();
  if (landmark) return { line1: match[1].trim(), landmark };
}
export const addressCopy = {
  en: [
    "Please provide a serviceable six-digit PIN.",
    "Confirm this address?",
    "Address updated.",
    "Please send your house number, address, landmark and PIN.",
  ],
  ta: [
    "சேவை உள்ள ஆறு இலக்க அஞ்சல் குறியீட்டை அனுப்பவும்.",
    "இந்த முகவரி சரியா?",
    "முகவரி புதுப்பிக்கப்பட்டது.",
    "வீட்டு எண், முகவரி, அருகிலுள்ள அடையாளம் மற்றும் அஞ்சல் குறியீட்டை அனுப்பவும்.",
  ],
  hi: [
    "कृपया सेवा क्षेत्र का छह अंकों का पिन दें।",
    "क्या पता सही है?",
    "पता बदल दिया गया है।",
    "मकान नंबर, पता, लैंडमार्क और पिन भेजें।",
  ],
  hinglish: [
    "Serviceable 6 digit PIN bhejiye.",
    "Address sahi hai?",
    "Address update ho gaya.",
    "House number, address, landmark aur PIN bhejiye.",
  ],
};
