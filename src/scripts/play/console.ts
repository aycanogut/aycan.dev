import { hiss } from './audio';
import { complete, type Host, runCommand } from './commands';
import { find } from './dom';
import { type Line, PROMPT, Terminal } from './terminal';

/**
 * Connects the page to the terminal: a text field takes what visitors type. In the room it
 * can't be seen, since it's all on the monitor; on small screens it has a log above it.
 */
export class Console {
  readonly terminal: Terminal;
  private input = find<HTMLInputElement>('[data-terminal-input]');
  private log = find('[data-terminal-log]');
  /** How many of the terminal's lines, since it was switched on, have been in the log. */
  private logged = 0;

  constructor(readonly host: Host) {
    this.terminal = new Terminal((command) => runCommand(command, this.terminal, host));
    this.terminal.onKey = () => {
      if (host.hasRoom)
        hiss({
          seconds: 0.03,
          volume: 0.09,
          type: 'bandpass',
          frequency: 1900 + Math.random() * 900,
        });
    };
    this.terminal.print(
      'Hi! This is my computer. You say it, I type it.',
      { text: 'Try help, or have a look around with ls.', tone: 'dim', run: 'help' },
      { text: '' },
    );
    this.input.addEventListener('input', () => this.terminal.want(this.input.value));
    this.input.addEventListener('keydown', (event) => this.keyDown(event));
    for (const button of document.querySelectorAll<HTMLElement>('[data-run]'))
      button.addEventListener('click', () =>
        this.use({ text: '', run: button.dataset.run }),
      );
  }

  focus() {
    this.input.focus({ preventScroll: true });
  }

  send(command: string) {
    this.terminal.send(command);
    this.input.value = '';
  }

  use({ run, href }: Line) {
    if (href) window.open(href, '_blank', 'noopener');
    else if (run) {
      this.send(run);
      // So visitors can go on typing. On a phone it would open the keyboard, unasked.
      if (this.host.hasRoom) this.focus();
    }
  }

  update(delta: number) {
    if (!this.host.hasRoom) this.terminal.catchUp();
    this.terminal.update(delta);
    this.updateLog();
  }

  /** Nobody's looking any more: what isn't typed yet won't be. */
  leave() {
    this.input.value = this.terminal.interrupt();
  }

  private keyDown(event: KeyboardEvent) {
    const { key } = event;
    if (event.isComposing) return;
    if (key === 'Enter') this.send(this.input.value);
    else if (key === 'ArrowUp' || key === 'ArrowDown')
      this.fill(this.terminal.recall(key === 'ArrowUp' ? -1 : 1));
    else if (
      key === 'Tab' &&
      !event.shiftKey &&
      complete(this.input.value) !== this.input.value
    )
      this.fill(complete(this.input.value));
    else return;
    event.preventDefault();
  }

  private fill(text: string) {
    this.input.value = text;
    this.terminal.want(text);
  }

  /** The lines as text on the page: to be seen on small screens, and for screen readers. */
  private updateLog() {
    const { lines, dropped } = this.terminal;
    const total = dropped + lines.length;
    const stillThere = Math.max(0, this.logged - dropped);
    while (this.log.childElementCount > stillThere) this.log.firstElementChild!.remove();
    if (this.logged === total) return;
    this.log.append(...lines.slice(stillThere).map((line) => this.element(line)));
    this.logged = total;
    this.log.scrollTop = this.log.scrollHeight;
  }

  private element(line: Line) {
    const { text, tone = 'plain', run, href, isInput } = line;
    const item = document.createElement('li');
    item.dataset.tone = isInput ? 'accent' : tone;
    if (run || href) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.addEventListener('click', () => this.use(line));
      item.append(button);
    } else item.textContent = isInput ? PROMPT + text : text || ' ';
    return item;
  }
}
