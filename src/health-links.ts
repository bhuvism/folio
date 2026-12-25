import type { Comparison, HealthTopic } from '../shared/types.ts';

export interface Link { text: string; url: string }

const ml = (text: string, path: string): Link => ({ text: `${text} (MedlinePlus)`, url: `https://medlineplus.gov/${path}` });
const nhs = (text: string, path: string): Link => ({ text: `${text} (NHS)`, url: `https://www.nhs.uk/${path}/` });
const about = (test: string, path: string) => ml(`About ${test}`, `lab-tests/${path}/`);

const LOWER_CHOLESTEROL = nhs('How to lower your cholesterol', 'conditions/high-cholesterol/how-to-lower-your-cholesterol');
const TSH = about('the TSH test', 'tsh-thyroid-stimulating-hormone-test');

/**
 * What to read about a result, by its side of the range. Hand-picked pages from
 * public health services; each was opened and checked. Advice on how to improve a
 * value appears only for the side it is right for: iron-rich food is wrong if iron is high.
 */
const LINKS: Record<HealthTopic, { low: Link[]; high: Link[] }> = {
  hemoglobin: { low: [nhs('Iron deficiency anaemia', 'conditions/iron-deficiency-anaemia'), nhs('Iron in your food', 'conditions/vitamins-and-minerals/iron')], high: [about('the haemoglobin test', 'hemoglobin-test')] },
  iron: { low: [nhs('Iron in your food', 'conditions/vitamins-and-minerals/iron'), nhs('Iron deficiency anaemia', 'conditions/iron-deficiency-anaemia')], high: [about('iron tests', 'iron-tests')] },
  b12_folate: { low: [nhs('Low vitamin B12 or folate', 'conditions/vitamin-b12-or-folate-deficiency-anaemia')], high: [about('vitamin B tests', 'vitamin-b-test')] },
  white_cells: both(about('white blood cells', 'white-blood-count-wbc')),
  platelets: both(about('platelet tests', 'platelet-tests')),
  blood_count: both(about('the blood count', 'complete-blood-count-cbc')),
  cholesterol: { low: [about('cholesterol levels', 'cholesterol-levels')], high: [LOWER_CHOLESTEROL, ml('Lower it with diet', 'howtolowercholesterolwithdiet.html')] },
  hdl: { low: [ml('How to raise your HDL', 'hdlthegoodcholesterol.html')], high: [about('cholesterol levels', 'cholesterol-levels')] },
  triglycerides: { low: [about('the triglycerides test', 'triglycerides-test')], high: [ml('How to lower triglycerides', 'triglycerides.html')] },
  glucose: { low: [ml('Low blood sugar', 'hypoglycemia.html')], high: [ml('How to prevent diabetes', 'howtopreventdiabetes.html'), ml('High blood sugar', 'hyperglycemia.html')] },
  liver_enzymes: { low: [about('liver tests', 'liver-function-tests')], high: [about('liver tests', 'liver-function-tests'), nhs('Fatty liver, a common cause', 'conditions/non-alcoholic-fatty-liver-disease')] },
  bilirubin: both(about('the bilirubin test', 'bilirubin-blood-test')),
  blood_protein: both(about('protein and albumin', 'total-protein-and-albumin-globulin-a-g-ratio')),
  kidney: { low: [ml('Kidney tests', 'kidneytests.html')], high: [ml('Kidney tests', 'kidneytests.html'), { text: 'Keeping kidneys healthy (NIDDK)', url: 'https://www.niddk.nih.gov/health-information/kidney-disease/chronic-kidney-disease-ckd/prevention' }] },
  uric_acid: { low: [about('the uric acid test', 'uric-acid-test')], high: [about('the uric acid test', 'uric-acid-test'), nhs('Gout, and how to prevent it', 'conditions/gout')] },
  urine_protein: both(about('protein in urine', 'protein-in-urine')),
  urine: both(ml('About urine tests', 'urinalysis.html')),
  sodium: both(about('the sodium test', 'sodium-blood-test')),
  potassium: { low: [ml('Potassium in your food', 'potassium.html'), about('the potassium test', 'potassium-blood-test')], high: [about('the potassium test', 'potassium-blood-test')] },
  electrolytes: both(about('electrolytes', 'electrolyte-panel')),
  tsh: { low: [TSH, nhs('Overactive thyroid', 'conditions/overactive-thyroid-hyperthyroidism')], high: [TSH, nhs('Underactive thyroid', 'conditions/underactive-thyroid-hypothyroidism')] },
  thyroid_hormones: { low: [nhs('Underactive thyroid', 'conditions/underactive-thyroid-hypothyroidism')], high: [nhs('Overactive thyroid', 'conditions/overactive-thyroid-hyperthyroidism')] },
  vitamin_d: { low: [nhs('How to get vitamin D', 'conditions/vitamins-and-minerals/vitamin-d'), ml('Vitamin D deficiency', 'vitaminddeficiency.html')], high: [about('the vitamin D test', 'vitamin-d-test')] },
  calcium: { low: [nhs('Calcium in your food', 'conditions/vitamins-and-minerals/calcium'), about('the calcium test', 'calcium-blood-test')], high: [about('the calcium test', 'calcium-blood-test')] },
  inflammation: both(about('the CRP test', 'c-reactive-protein-crp-test')),
  esr: both(about('the ESR test', 'erythrocyte-sedimentation-rate-esr')),
  prolactin: both(about('the prolactin test', 'prolactin-levels')),
  psa: both(about('the PSA test', 'prostate-specific-antigen-psa-test')),
  other: both(ml('How to understand lab results', 'lab-tests/how-to-understand-your-lab-results/')),
};

function both(link: Link) { return { low: [link], high: [link] }; }

/** Links for a result that stands out. None for normal results, or ones from before topics. */
export function healthLinks({ topic, level, outcome, value, low, high }: Comparison): Link[] {
  if (!topic || !level || level === 'normal') return [];
  // Within the range but close to a limit: which one?
  const nearLow = value !== undefined && low !== undefined && (high === undefined || value - low < high - value);
  return LINKS[topic]?.[outcome === 'below' || (outcome === 'within' && nearLow) ? 'low' : 'high'] ?? [];
}
