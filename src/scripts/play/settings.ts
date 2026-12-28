/** What visitors can change in the room, from the computer on the desk. */
export interface Settings {
  accent: string;
  /** 0 is lights out, 1 is how the room normally is. */
  lights: number;
  typingSpeed: number;
}

export const ACCENTS = {
  amber: '#f5a94f',
  pink: '#ff5fa8',
  blue: '#45e0ff',
  green: '#8ee06f',
  purple: '#b79cff',
};
export const MAX_TYPING_SPEED = 5;

export const settings: Settings = { accent: ACCENTS.amber, lights: 1, typingSpeed: 1 };
const listeners = new Set<() => void>();
export const onSettingsChange = (listener: () => void) => listeners.add(listener);

export function change(changes: Partial<Settings>) {
  Object.assign(settings, changes);
  document.documentElement.style.setProperty('--color-accent', settings.accent);
  listeners.forEach((listener) => listener());
}
