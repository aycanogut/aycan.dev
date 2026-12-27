export interface Project {
  /** Display name of the project. */
  title: string;
  /** One sentence for visitors who have never heard of it: what it is and who it's for. */
  description: string;
  /** Tech used, shown inline in the list. */
  stack: string[];
  /** Live URL. */
  url?: string;
  /** Shown in the link's place when there is no `url`. */
  note?: string;
}

/** Client work, newest / most relevant first. */
export const clientProjects: Project[] = [
  {
    title: 'Tipstory',
    description:
      'Microlearning platform where companies create story-style lessons, send them to their people and track the results. I work on it full-stack, as part of a team.',
    stack: ['Next.js', 'TypeScript', 'styled-components', 'NestJS'],
    url: 'https://www.tipstory.io/',
  },
  {
    title: 'Türkiye Bankalar Birliği',
    description:
      'Training portal of the Banks Association of Türkiye, with a searchable course catalogue and free digital courses.',
    stack: ['Next.js', 'TypeScript', 'Tailwind CSS', 'Radix UI'],
    url: 'https://egitim.tbb.org.tr/',
  },
  {
    title: 'İSO Akademi',
    description:
      'Training site of the Istanbul Chamber of Industry, for its courses, webinars and Mini MBA programmes.',
    stack: ['Next.js', 'TypeScript', 'Tailwind CSS', 'Redux Toolkit'],
    url: 'https://isoakademi.com/',
  },
  {
    title: 'Öğretmen Akademisi Vakfı',
    description:
      'Extensive admin panel that a teacher training foundation uses to run all of its processes.',
    stack: ['Next.js', 'TypeScript', 'Mantine', 'Redux Toolkit'],
    note: 'Internal tool',
  },
  {
    title: 'Kamu İhale Kurumu',
    description:
      'Online training platform of the Turkish Public Procurement Authority, on procurement law and its e-tender system.',
    stack: ['Next.js', 'TypeScript', 'Tailwind CSS', 'Radix UI'],
    url: 'https://akademi.kik.gov.tr/',
  },
  {
    title: 'TEGEP',
    description:
      'Website of a learning and development association, with its training programmes, events and news.',
    stack: ['Next.js', 'TypeScript', 'styled-components', 'Ant Design'],
    url: 'https://tegep.org/',
  },
  {
    title: 'Logo Akademi',
    description:
      'Training platform of the business software company Logo, for its employees, partners and customers.',
    stack: ['Next.js', 'styled-components', 'Sass', 'Ant Design'],
    url: 'https://logoakademi.com.tr/',
  },
];

/**
 * Personal / passion projects, newest / most relevant first.
 */
export const personalProjects: Project[] = [
  {
    title: 'TOYZ Webzine',
    description:
      'Bilingual webzine on skateboarding, graffiti and independent music, with articles and events.',
    stack: ['Next.js', 'TypeScript', 'Tailwind CSS', 'Payload CMS'],
    url: 'https://toyzwebzine.com',
  },
  {
    title: 'Efe Karadağlı Portfolio',
    description: 'Bilingual portfolio of an illustrator and animator.',
    stack: ['Astro', 'React', 'TypeScript', 'Tailwind CSS'],
    url: 'https://efekaradagli.com',
  },
];
