// Syllabus taxonomy: Subject -> Division -> Chapter (NCERT Class 11 + 12 based).
// Topic and Concept levels are filled in per question by the AI (and can be edited in review).
// Shared by the browser app and the Netlify functions, so keep it dependency-free.

export const SUBJECTS = {
  Physics: {
    'General & Math Tools': [
      'Units and Measurements',
      'Mathematical Tools (Vectors & Calculus)',
      'Experimental Skills',
    ],
    Mechanics: [
      'Motion in a Straight Line',
      'Motion in a Plane',
      'Laws of Motion',
      'Work, Energy and Power',
      'System of Particles and Rotational Motion',
      'Gravitation',
      'Mechanical Properties of Solids',
      'Mechanical Properties of Fluids',
    ],
    'Thermal Physics': ['Thermal Properties of Matter', 'Thermodynamics', 'Kinetic Theory'],
    'Oscillations & Waves': ['Oscillations', 'Waves'],
    'Electricity & Magnetism': [
      'Electric Charges and Fields',
      'Electrostatic Potential and Capacitance',
      'Current Electricity',
      'Moving Charges and Magnetism',
      'Magnetism and Matter',
      'Electromagnetic Induction',
      'Alternating Current',
      'Electromagnetic Waves',
    ],
    Optics: ['Ray Optics and Optical Instruments', 'Wave Optics'],
    'Modern Physics': [
      'Dual Nature of Radiation and Matter',
      'Atoms',
      'Nuclei',
      'Semiconductor Electronics',
    ],
  },
  Chemistry: {
    'Physical Chemistry': [
      'Some Basic Concepts of Chemistry (Mole Concept)',
      'Structure of Atom',
      'States of Matter',
      'Chemical Thermodynamics',
      'Chemical Equilibrium',
      'Ionic Equilibrium',
      'Redox Reactions and Volumetric Analysis',
      'Solutions',
      'Electrochemistry',
      'Chemical Kinetics',
      'Solid State',
      'Surface Chemistry',
    ],
    'Inorganic Chemistry': [
      'Classification of Elements and Periodicity',
      'Chemical Bonding and Molecular Structure',
      'Hydrogen',
      's-Block Elements',
      'p-Block Elements (Groups 13-14)',
      'p-Block Elements (Groups 15-18)',
      'd- and f-Block Elements',
      'Coordination Compounds',
      'Metallurgy',
      'Salt Analysis (Practical Chemistry)',
    ],
    'Organic Chemistry': [
      'Organic Chemistry - Basic Principles (GOC, IUPAC, Isomerism)',
      'Hydrocarbons',
      'Haloalkanes and Haloarenes',
      'Alcohols, Phenols and Ethers',
      'Aldehydes, Ketones and Carboxylic Acids',
      'Amines',
      'Biomolecules',
      'Polymers',
      'Chemistry in Everyday Life',
      'Practical Organic Chemistry',
    ],
  },
  Biology: {
    'Diversity of Living World': [
      'The Living World',
      'Biological Classification',
      'Plant Kingdom',
      'Animal Kingdom',
    ],
    'Structural Organisation': [
      'Morphology of Flowering Plants',
      'Anatomy of Flowering Plants',
      'Structural Organisation in Animals',
    ],
    'Cell Biology': ['Cell: The Unit of Life', 'Biomolecules (Biology)', 'Cell Cycle and Cell Division'],
    'Plant Physiology': [
      'Transport in Plants',
      'Mineral Nutrition',
      'Photosynthesis in Higher Plants',
      'Respiration in Plants',
      'Plant Growth and Development',
    ],
    'Human Physiology': [
      'Digestion and Absorption',
      'Breathing and Exchange of Gases',
      'Body Fluids and Circulation',
      'Excretory Products and their Elimination',
      'Locomotion and Movement',
      'Neural Control and Coordination',
      'Chemical Coordination and Integration',
    ],
    Reproduction: [
      'Sexual Reproduction in Flowering Plants',
      'Human Reproduction',
      'Reproductive Health',
    ],
    'Genetics & Evolution': [
      'Principles of Inheritance and Variation',
      'Molecular Basis of Inheritance',
      'Evolution',
    ],
    'Biology in Human Welfare': ['Human Health and Disease', 'Microbes in Human Welfare'],
    Biotechnology: [
      'Biotechnology: Principles and Processes',
      'Biotechnology and its Applications',
    ],
    Ecology: ['Organisms and Populations', 'Ecosystem', 'Biodiversity and Conservation'],
  },
  Mathematics: {
    Algebra: [
      'Sets, Relations and Functions',
      'Complex Numbers and Quadratic Equations',
      'Matrices and Determinants',
      'Permutations and Combinations',
      'Binomial Theorem',
      'Sequences and Series',
    ],
    Trigonometry: ['Trigonometric Functions and Equations', 'Inverse Trigonometric Functions'],
    'Coordinate Geometry': ['Straight Lines', 'Circles', 'Conic Sections'],
    Calculus: [
      'Limits, Continuity and Differentiability',
      'Applications of Derivatives',
      'Integrals',
      'Applications of Integrals (Area)',
      'Differential Equations',
    ],
    'Vectors & 3D': ['Vector Algebra', 'Three Dimensional Geometry'],
    'Statistics & Probability': ['Statistics', 'Probability'],
  },
};

export const SUBJECT_ORDER = ['Physics', 'Chemistry', 'Biology', 'Mathematics'];

// Fixed categorical colour slot per subject (colour follows the entity, never its rank).
export const SUBJECT_SLOT = { Physics: 1, Chemistry: 2, Biology: 3, Mathematics: 4 };

// Default "at least" targets. NEET 650+/720 split: Physics 150/180, Chemistry 160/180, Biology 340/360.
export const DEFAULT_SETTINGS = {
  targetScore: 650,
  targetMax: 720,
  subjectTargetPct: { Physics: 83.3, Chemistry: 88.9, Biology: 94.4, Mathematics: 90 },
  dailyNewCards: 20,
  dailyReviewCards: 60,
  examDate: '',
};

// What she tags on a wrong / skipped question in review.
export const MISTAKE_TYPES = [
  { id: 'concept', label: 'Concept gap' },
  { id: 'formula', label: 'Formula not remembered' },
  { id: 'silly', label: 'Silly mistake' },
  { id: 'calc', label: 'Calculation error' },
  { id: 'misread', label: 'Misread question' },
  { id: 'guess', label: 'Guessed' },
  { id: 'time', label: 'Time pressure' },
];
export const SKIP_REASONS = [
  { id: 'dontknow', label: "Didn't know" },
  { id: 'notsure', label: 'Not confident' },
  { id: 'notime', label: 'No time' },
];
export const MISTAKE_LABEL = Object.fromEntries(
  [...MISTAKE_TYPES, ...SKIP_REASONS].map((m) => [m.id, m.label]),
);

// Normalised error patterns the AI must pick from, so they aggregate cleanly across tests.
export const ERROR_PATTERNS = [
  'Concept not understood',
  'Formula recalled wrongly',
  'Sign / direction error',
  'Unit or conversion error',
  'Calculation / arithmetic slip',
  'Misread question / missed keyword',
  'Diagram or graph misinterpreted',
  'NCERT fact not remembered',
  'Exception / special case missed',
  'Incomplete analysis (missed a case)',
  'Correct work, wrong option marked',
  'Not attempted / no approach',
];

export const CARD_TYPES = {
  formula: 'Formula',
  concept: 'Concept',
  trap: 'Trap',
  fact: 'NCERT fact',
};

// ---------- lookup + normalisation ----------

const CHAPTER_INDEX = [];
for (const subject of Object.keys(SUBJECTS)) {
  for (const division of Object.keys(SUBJECTS[subject])) {
    for (const chapter of SUBJECTS[subject][division]) {
      CHAPTER_INDEX.push({ subject, division, chapter, tokens: tokens(chapter) });
    }
  }
}

const ALIASES = {
  kinematics: 'Motion in a Straight Line',
  'projectile motion': 'Motion in a Plane',
  'circular motion': 'Motion in a Plane',
  'relative motion': 'Motion in a Plane',
  'newtons laws of motion': 'Laws of Motion',
  nlm: 'Laws of Motion',
  friction: 'Laws of Motion',
  'work power energy': 'Work, Energy and Power',
  'work energy power': 'Work, Energy and Power',
  'collisions': 'Work, Energy and Power',
  'centre of mass': 'System of Particles and Rotational Motion',
  'center of mass': 'System of Particles and Rotational Motion',
  'rotational motion': 'System of Particles and Rotational Motion',
  vectors: 'Mathematical Tools (Vectors & Calculus)',
  'basic maths': 'Mathematical Tools (Vectors & Calculus)',
  'mole concept': 'Some Basic Concepts of Chemistry (Mole Concept)',
  stoichiometry: 'Some Basic Concepts of Chemistry (Mole Concept)',
  'atomic structure': 'Structure of Atom',
  'periodic table': 'Classification of Elements and Periodicity',
  periodicity: 'Classification of Elements and Periodicity',
  'periodic properties': 'Classification of Elements and Periodicity',
  'chemical bonding': 'Chemical Bonding and Molecular Structure',
  redox: 'Redox Reactions and Volumetric Analysis',
  'volumetric analysis': 'Redox Reactions and Volumetric Analysis',
  titration: 'Redox Reactions and Volumetric Analysis',
  goc: 'Organic Chemistry - Basic Principles (GOC, IUPAC, Isomerism)',
  'general organic chemistry': 'Organic Chemistry - Basic Principles (GOC, IUPAC, Isomerism)',
  isomerism: 'Organic Chemistry - Basic Principles (GOC, IUPAC, Isomerism)',
  iupac: 'Organic Chemistry - Basic Principles (GOC, IUPAC, Isomerism)',
  'gaseous state': 'States of Matter',
  thermochemistry: 'Chemical Thermodynamics',
  genetics: 'Principles of Inheritance and Variation',
  'molecular biology': 'Molecular Basis of Inheritance',
  'cell cycle': 'Cell Cycle and Cell Division',
  'cell biology': 'Cell: The Unit of Life',
};

function tokens(s) {
  return new Set(
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t && !['and', 'the', 'of', 'in', 'its', 'a', 'to', 'their'].includes(t)),
  );
}

function simplify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function canonicalSubject(s) {
  const v = simplify(s);
  if (!v) return '';
  if (v.startsWith('phy')) return 'Physics';
  if (v.startsWith('chem')) return 'Chemistry';
  if (v.startsWith('bio') || v.startsWith('bot') || v.startsWith('zoo')) return 'Biology';
  if (v.startsWith('math')) return 'Mathematics';
  return SUBJECT_ORDER.find((x) => simplify(x) === v) || '';
}

/** Map a free-text chapter (and optional subject hint) to the canonical {subject, division, chapter}. */
export function normalizeChapter(chapter, subjectHint) {
  const subject = canonicalSubject(subjectHint);
  const pool = subject ? CHAPTER_INDEX.filter((c) => c.subject === subject) : CHAPTER_INDEX;
  const v = simplify(chapter);
  if (!v) return { subject, division: '', chapter: '' };

  const exact = pool.find((c) => simplify(c.chapter) === v);
  if (exact) return pick(exact);

  for (const [alias, target] of Object.entries(ALIASES)) {
    if (v === alias || v.includes(alias)) {
      const hit = pool.find((c) => c.chapter === target);
      if (hit) return pick(hit);
    }
  }

  const t = tokens(chapter);
  let best = null;
  let bestScore = 0;
  for (const c of pool) {
    let inter = 0;
    for (const x of t) if (c.tokens.has(x)) inter++;
    const score = inter / Math.max(1, Math.min(t.size, c.tokens.size));
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  if (best && bestScore >= 0.6) return pick(best);
  return { subject, division: '', chapter: String(chapter).trim() };
}

function pick(c) {
  return { subject: c.subject, division: c.division, chapter: c.chapter };
}

export function divisionOf(subject, chapter) {
  const hit = CHAPTER_INDEX.find((c) => c.subject === subject && c.chapter === chapter);
  return hit ? hit.division : '';
}

export function chaptersOf(subject) {
  return CHAPTER_INDEX.filter((c) => c.subject === subject).map((c) => c.chapter);
}

/** Compact text of the taxonomy for AI prompts. */
export function taxonomyPrompt(subjects) {
  const list = subjects && subjects.length ? subjects : SUBJECT_ORDER;
  return list
    .filter((s) => SUBJECTS[s])
    .map(
      (s) =>
        `${s}:\n` +
        Object.entries(SUBJECTS[s])
          .map(([d, chs]) => `  [${d}] ${chs.join(' | ')}`)
          .join('\n'),
    )
    .join('\n');
}
