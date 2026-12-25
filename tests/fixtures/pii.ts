// A small made-up test set in English and French. Every number here is fake.
// Each case lists the personal details a careful reader would want hidden.
// SINs and card numbers in the "should find" cases pass the Luhn check, like real ones do.

export interface PiiCase {
  text: string;
  expect: [kind: string, value: string][];
}

export const cases: PiiCase[] = [
  // Social Insurance Numbers
  { text: 'My SIN is 046 454 286.', expect: [['sin', '046 454 286']] },
  { text: 'SIN: 046-454-286', expect: [['sin', '046-454-286']] },
  { text: 'Mon NAS est le 046454286, merci.', expect: [['sin', '046454286']] },
  { text: 'Numéro d\'assurance sociale : 130 692 544', expect: [['sin', '130 692 544']] },
  // Nine digits that fail the check are not SINs.
  { text: 'Order number 123 456 789 shipped.', expect: [] },
  { text: 'The file has 987654321 bytes.', expect: [] },
  // Cards
  { text: 'Card 4111 1111 1111 1111 exp 12/29', expect: [['card', '4111 1111 1111 1111']] },
  { text: 'Ma carte est 5555-5555-5555-4444.', expect: [['card', '5555-5555-5555-4444']] },
  { text: 'Amex 378282246310005', expect: [['card', '378282246310005']] },
  { text: 'Tracking 1234 5678 9012 3456 was delivered.', expect: [] },
  { text: 'Id 0000 0000 0000 0000', expect: [] },
  // Phones
  { text: 'Call me at 403-555-0199 tonight.', expect: [['phone', '403-555-0199']] },
  { text: 'Appelez le (514) 555-0142 après 17 h.', expect: [['phone', '(514) 555-0142']] },
  { text: 'Tel. +1 587 555 0100', expect: [['phone', '+1 587 555 0100']] },
  { text: 'Phone: 604.555.0123', expect: [['phone', '604.555.0123']] },
  { text: 'It costs 1,234.56 and weighs 100-200-3000 grams.', expect: [] },
  { text: 'Version 2026.12.25 build 1055550199', expect: [] },
  // Email
  { text: 'Write to pat.sample@example.com please.', expect: [['email', 'pat.sample@example.com']] },
  { text: 'Courriel : Marie-Ève.Tremblay@exemple.qc.ca', expect: [['email', 'Marie-Ève.Tremblay@exemple.qc.ca']] },
  { text: 'Use the @mention feature or email@ nothing.', expect: [] },
  // Postal codes
  { text: 'I live at 123 Sample Street SW, Calgary, T2P 1J9.', expect: [['postal', 'T2P 1J9']] },
  { text: 'Code postal H3Z2Y7, Montréal', expect: [['postal', 'H3Z2Y7']] },
  { text: 'Part number D1F 2Q3 and model W4O 5U6.', expect: [] },
  // Health cards
  { text: 'My OHIP number is 1234-567-890-AB.', expect: [['health', '1234-567-890-AB']] },
  { text: 'Carte RAMQ : TREM 8512 0119', expect: [['health', 'TREM 8512 0119']] },
  { text: 'Alberta health card 12345-6789', expect: [['health', '12345-6789']] },
  { text: 'BC care card 9123 456 789', expect: [['health', '9123 456 789']] },
  // Secrets
  { text: 'API_KEY=sk-sample-0000000000000000000000000000', expect: [['secret', 'sk-sample-0000000000000000000000000000']] },
  { text: 'My password is Tulip!Garden42 for the bank.', expect: [['secret', 'Tulip!Garden42']] },
  { text: 'Mon mot de passe est Jardin2026! pour le site.', expect: [['secret', 'Jardin2026!']] },
  { text: 'token: ghp_abcdefghijklmnopqrstuvwxyz0123456789', expect: [['secret', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789']] },
  { text: 'Choose a strong password and keep the secret safe.', expect: [] },
  // Several in one message
  {
    text: 'I sent him my SIN 046 454 286, my phone 403-555-0199 and my address, 123 Sample Street SW, Calgary, T2P 1J9. My email is pat.sample@example.com.',
    expect: [
      ['sin', '046 454 286'],
      ['phone', '403-555-0199'],
      ['postal', 'T2P 1J9'],
      ['email', 'pat.sample@example.com'],
    ],
  },
  // Ordinary text with numbers
  { text: 'The meeting is on December 14, 2026 at 3:30 p.m. in room 204.', expect: [] },
  { text: 'We planted 12 tomatoes, 24 peas and 36 carrots in 2026.', expect: [] },
  { text: 'La réunion est le 14 décembre 2026 à 15 h 30, salle 204.', expect: [] },
  { text: 'Invoice 2026-0042 totals $1,250.00 CAD.', expect: [] },
];
