export function find<Type extends HTMLElement = HTMLElement>(
  selector: string,
  inside: ParentNode = document,
) {
  const element = inside.querySelector<Type>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
}
