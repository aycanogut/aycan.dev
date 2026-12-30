/** Mark the header link of the section being read and slide the marker under it. */
export function mountSectionNav() {
  const nav = document.querySelector<HTMLElement>('[data-section-nav]');
  const marker = nav?.querySelector<HTMLElement>('[data-section-marker]');
  if (!nav || !marker) return;

  const entries = Array.from(nav.querySelectorAll('a')).flatMap((link) => {
    const section = document.querySelector(link.hash);
    return section ? [{ link, section }] : [];
  });

  const update = () => {
    // The last section that has reached the middle of the screen. Parts without a
    // link of their own count towards the section before them.
    const middle = window.innerHeight / 2;
    const current =
      entries.findLast(({ section }) => section.getBoundingClientRect().top <= middle) ??
      entries[0];
    if (!current) return;

    entries.forEach(({ link }) => {
      if (link === current.link) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    marker.style.width = `${current.link.offsetWidth}px`;
    marker.style.translate = `${current.link.offsetLeft}px`;
  };

  // Fires only when a section's edge crosses the middle of the screen.
  const observer = new IntersectionObserver(update, { rootMargin: '-50% 0px -50% 0px' });
  entries.forEach(({ section }) => observer.observe(section));

  // Link widths change with the breakpoint and once the font has loaded.
  new ResizeObserver(update).observe(nav);
}
