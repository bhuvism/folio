import type { Segment } from '../shared/types.ts';
import type { Link } from './health-links.ts';

const INDIA = /^(in|ind|india|republic of india|union of india)$/i;
const UK = /^(uk|gbr|gb|united kingdom|great britain|united kingdom of great britain.*)$/i;

/** Official pages and tips for a type of document. Every link was opened and checked. */
export function nextSteps(segment: Segment): { links: Link[]; tips: string[] } {
  const country = String(segment.fields?.issuing_country?.value ?? '').trim();
  const by = (india: Link, uk: Link) => (INDIA.test(country) ? [india] : UK.test(country) ? [uk] : []);
  switch (segment.type) {
    case 'driving_licence':
      return { tips: [], links: by({ text: 'Renew on Parivahan Sarathi', url: 'https://sarathi.parivahan.gov.in/' }, { text: 'Renew on GOV.UK', url: 'https://www.gov.uk/renew-driving-licence' }) };
    case 'passport':
      return {
        tips: ['Many countries want at least 6 months left on a passport when you travel.'],
        links: by({ text: 'Renew on Passport Seva', url: 'https://www.passportindia.gov.in/' }, { text: 'Renew on GOV.UK', url: 'https://www.gov.uk/renew-adult-passport' }),
      };
    case 'aadhaar_card':
      return { tips: ['When you share your Aadhaar, use the masked version: it shows only the last 4 digits.'], links: [{ text: 'Get a masked copy on myAadhaar', url: 'https://myaadhaar.uidai.gov.in/' }] };
    case 'pan_card':
      return { tips: ['A PAN card has no expiry date.'], links: [{ text: 'Income Tax portal', url: 'https://www.incometax.gov.in/' }] };
    case 'voter_id':
      return { tips: ['Moved house? Update your address so that you can vote where you live.'], links: [{ text: 'Voters’ Service Portal', url: 'https://voters.eci.gov.in/' }] };
    case 'prescription':
      return { tips: [], links: [{ text: 'Look up a medicine (MedlinePlus)', url: 'https://medlineplus.gov/druginformation.html' }] };
    default:
      return { tips: [], links: [] };
  }
}
