/* In a self-service session, the empty seat of the second person copies the invite link. */
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-act="share"]')) return;
  try {
    await navigator.clipboard.writeText(location.origin + location.pathname + location.search);
    toast('Link kopiert');
  } catch (x) {
    prompt('Link', location.origin + location.pathname + location.search);
  }
});
