import { clientProjects, personalProjects } from '@/data/projects';
import { site, socials, techStack } from '@/data/site';
import { ACCENTS, change, MAX_TYPING_SPEED, settings } from './settings';
import type { Line, Terminal } from './terminal';
import { TUNES } from './tunes';

const projects = [...clientProjects, ...personalProjects];

/** What the commands can do outside of the terminal. */
export interface Host {
  /** The room is there to be seen: not on small screens. */
  hasRoom: boolean;
  record: {
    playing: boolean;
    start(): void;
    stop(): void;
    change(index: number): void;
    tune: { title: string };
  };
  /** Sends the cat to the keyboard; false when it's already busy. */
  callCat(): boolean;
  goTo(activity: 'drive' | 'drums'): void;
  leave(): void;
}

interface Command {
  /** How it's written in the help, with what goes behind it. */
  usage?: string;
  help?: string;
  /** Does something that only shows in the room. */
  needsRoom?: boolean;
  /** What can go behind it, for the Tab key. */
  options?: string[];
  run(rest: string, terminal: Terminal, host: Host): void;
}

const dim = (text: string): Line => ({ text, tone: 'dim' });
const error = (text: string): Line => ({ text, tone: 'error' });
const ON_THE_WAY = 'On my way.';

const FILES: Record<string, (terminal: Terminal, host: Host) => void> = {
  'about.md': (terminal) => COMMANDS.about.run('', terminal, null!),
  'projects.md': (terminal) => COMMANDS.projects.run('', terminal, null!),
  'room.json': (terminal) =>
    terminal.print(
      '{',
      `  "color": "${nameOfAccent()}",`,
      `  "lights": ${Math.round(settings.lights * 100)},`,
      `  "speed": ${settings.typingSpeed}`,
      '}',
      dim('Try: color pink, lights 20, speed 4'),
    ),
  'pamuk.cat': (terminal, host) => {
    if (!host.hasRoom)
      terminal.print('Pamuk is asleep. The cat only wakes up in the 3D room.');
    else if (host.callCat())
      terminal.print(
        'Oh no. You called the cat.',
        dim('Pamuk is coming for the keyboard.'),
      );
    else terminal.print('Pamuk is busy.');
  },
};

export const COMMANDS: Record<string, Command> = {
  help: {
    run(_, terminal, { hasRoom }) {
      for (const { usage, help, needsRoom } of Object.values(COMMANDS))
        if (usage && help && (hasRoom || !needsRoom))
          terminal.print({
            text: `${usage.padEnd(18)}${help}`,
            run: usage.split(' ')[0],
          });
    },
  },
  projects: {
    usage: 'projects',
    help: "what I've built",
    run(_, terminal) {
      projects.forEach(({ title }, index) =>
        terminal.print({
          text: `${String(index + 1).padStart(2)}  ${title}`,
          run: `open ${index + 1}`,
        }),
      );
      terminal.print(dim('open 1 tells you more about the first one.'));
    },
  },
  open: {
    usage: 'open <number>',
    help: 'more about one of them',
    run(rest, terminal) {
      const project =
        projects[Number(rest) - 1] ?? projects.find(({ title }) => matches(title, rest));
      if (!rest || !project) {
        terminal.print(
          error(rest ? `There's no project ${rest}.` : 'Which one? Like this: open 1'),
        );
        return;
      }
      const { title, description, stack, url, note } = project;
      terminal.print({ text: title, tone: 'accent' }, description, dim(stack.join(', ')));
      if (url) terminal.print({ text: `${url} ↗`, tone: 'accent', href: url });
      else if (note) terminal.print(dim(note));
    },
  },
  about: {
    usage: 'about',
    help: 'who I am',
    run(_, terminal) {
      terminal.print(
        { text: site.name, tone: 'accent' },
        `${site.role} at ${site.company}, in ${site.location}.`,
        'I build production interfaces for the web, and open-source my own work on the side.',
      );
      if (site.available) terminal.print(dim('Open to interesting problems.'));
    },
  },
  stack: {
    usage: 'stack',
    help: 'what I work with',
    run(_, terminal) {
      for (const { label, items } of techStack)
        terminal.print(`${label.padEnd(18)}${items.join(', ')}`);
    },
  },
  contact: {
    usage: 'contact',
    help: 'how to reach me',
    run(_, terminal) {
      for (const { label, href } of socials)
        terminal.print({
          text: `${label.padEnd(18)}${href.replace(/^mailto:|^https:\/\/(www\.)?/, '')}`,
          href,
        });
    },
  },
  play: {
    usage: 'play',
    help: 'put a record on',
    run(rest, terminal, { record }) {
      if (rest) {
        const index = TUNES.findIndex(
          ({ title }, place) => rest === String(place + 1) || matches(title, rest),
        );
        if (index < 0) {
          terminal.print(error('I don’t have that one.'));
          return;
        }
        record.change(index);
      }
      record.start();
      terminal.print({ text: `♪ ${record.tune.title}`, tone: 'accent' });
      TUNES.forEach(({ title }, index) => {
        if (title !== record.tune.title)
          terminal.print({
            text: `play ${index + 1}  ${title}`,
            tone: 'dim',
            run: `play ${index + 1}`,
          });
      });
      terminal.print(dim('stop takes it off again.'));
    },
  },
  stop: {
    run(_, terminal, { record }) {
      terminal.print(record.playing ? 'Silence.' : 'Nothing is playing. Try: play');
      record.stop();
    },
  },
  drive: goTo('drive', 'play a game'),
  drums: goTo('drums', 'make some noise'),
  lights: {
    usage: 'lights off',
    help: 'or on, or 0 to 100',
    needsRoom: true,
    options: ['on', 'off'],
    run(rest, terminal) {
      const share = { on: 100, off: 0 }[rest] ?? Number.parseInt(rest);
      if (!(share >= 0 && share <= 100)) {
        terminal.print(error('Like this: lights off, or lights 40'));
        return;
      }
      change({ lights: share / 100 });
      terminal.print(share ? `Lights at ${share}%.` : 'Good night.');
    },
  },
  color: {
    usage: 'color pink',
    help: `or ${Object.keys(ACCENTS)
      .filter((name) => name !== 'pink')
      .join(', ')}`,
    options: Object.keys(ACCENTS),
    run(rest, terminal) {
      const accent = Object.hasOwn(ACCENTS, rest)
        ? ACCENTS[rest as keyof typeof ACCENTS]
        : null;
      if (!accent) {
        terminal.print(error(`I have ${Object.keys(ACCENTS).join(', ')}.`));
        return;
      }
      change({ accent });
      terminal.print({ text: `The whole site is ${rest} now.`, tone: 'accent' });
    },
  },
  speed: {
    usage: 'speed 4',
    help: `how fast I type, 1 to ${MAX_TYPING_SPEED}`,
    needsRoom: true,
    run(rest, terminal) {
      const typingSpeed = Number(rest);
      if (!(typingSpeed >= 1 && typingSpeed <= MAX_TYPING_SPEED)) {
        terminal.print(error(`From 1 to ${MAX_TYPING_SPEED}, please.`));
        return;
      }
      change({ typingSpeed });
      terminal.print(typingSpeed > 3 ? 'Somebody has a deadline.' : 'As you wish.');
    },
  },
  ls: {
    usage: 'ls',
    help: 'look around in my files',
    run(_, terminal) {
      for (const name of Object.keys(FILES))
        terminal.print({ text: name, run: `cat ${name}` });
    },
  },
  cat: {
    options: Object.keys(FILES),
    run(rest, terminal, host) {
      const file = Object.hasOwn(FILES, rest) ? FILES[rest] : null;
      if (file) file(terminal, host);
      else
        terminal.print(
          error(rest ? `cat: ${rest}: No such file` : 'cat: which file? ls shows them.'),
        );
    },
  },
  clear: { run: (_, terminal) => terminal.clear() },
  exit: { run: (_, __, host) => host.leave() },
  echo: { run: (rest, terminal) => terminal.print(rest) },
  whoami: { run: (_, terminal) => terminal.print('A visitor. Make yourself at home.') },
  sudo: { run: (_, terminal) => terminal.print(error('Only Pamuk has root here.')) },
  rm: { run: (_, terminal) => terminal.print(error('Let’s not.')) },
  vim: { run: (_, terminal) => terminal.print('We’d never get out again.') },
};

const ALIASES: Record<string, string> = {
  '?': 'help',
  dir: 'ls',
  quit: 'exit',
  q: 'exit',
  ':q': 'exit',
  cls: 'clear',
  colour: 'color',
  light: 'lights',
  music: 'play',
  game: 'drive',
  email: 'contact',
  hello: 'whoami',
  hi: 'whoami',
};

export function runCommand(line: string, terminal: Terminal, host: Host) {
  const [, name = '', rest = ''] = line.trim().match(/^(\S+)\s*(.*)$/) ?? [];
  if (!name) return;
  const key = name.toLowerCase();
  const command = Object.hasOwn(COMMANDS, key)
    ? COMMANDS[key]
    : COMMANDS[ALIASES[key] ?? ''];
  if (!command)
    terminal.print(error(`${name}: command not found`), {
      text: 'help shows what there is.',
      tone: 'dim',
      run: 'help',
    });
  else if (command.needsRoom && !host.hasRoom)
    terminal.print('That one needs the 3D room, and it isn’t running here.');
  else command.run(key === 'echo' ? rest : rest.toLowerCase(), terminal, host);
}

/** Finishes a word that has been started, if there's only one it can be. */
export function complete(line: string) {
  const [name, ...rest] = line.split(' ');
  const isName = !rest.length;
  const names = isName ? Object.keys(COMMANDS) : (COMMANDS[name]?.options ?? []);
  const started = isName ? name : rest.join(' ');
  const found = names.filter((candidate) => candidate.startsWith(started));
  if (!started && isName) return line;
  if (found.length !== 1) return line;
  return isName ? `${found[0]} ` : `${name} ${found[0]}`;
}

function goTo(activity: 'drive' | 'drums', help: string): Command {
  return {
    usage: activity,
    help,
    run(_, terminal, host) {
      terminal.print(ON_THE_WAY);
      host.goTo(activity);
    },
  };
}

const matches = (title: string, text: string) =>
  text !== '' && title.toLocaleLowerCase('tr').includes(text.toLocaleLowerCase('tr'));

const nameOfAccent = () =>
  Object.entries(ACCENTS).find(([, accent]) => accent === settings.accent)?.[0];
