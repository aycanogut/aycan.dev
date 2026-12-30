const CONFIRMATION_MS = 2000;

/** Copy the email address on click and confirm it on the button for a moment. */
export function mountCopyEmail() {
  const button = document.querySelector<HTMLButtonElement>('[data-copy-email]');
  const status = document.querySelector<HTMLElement>('[data-copy-status]');
  const email = button?.dataset.copyEmail;
  // The clipboard is missing on insecure origins: the button then stays hidden.
  if (!button || !status || !email || !navigator.clipboard) return;

  let resetTimer = 0;

  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(email);
    } catch {
      // Permission denied: no confirmation, the address is still there to select.
      return;
    }

    button.dataset.copied = '';
    status.textContent = 'Email address copied';

    window.clearTimeout(resetTimer);
    resetTimer = window.setTimeout(() => {
      delete button.dataset.copied;
      status.textContent = '';
    }, CONFIRMATION_MS);
  });
}
