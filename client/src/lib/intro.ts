// The logo intro lives in index.html so it shows before any script loads. Anything that still
// has to load keeps it up, so people see one logo from start to finish.
const el = document.getElementById('intro');
let holds = 0;
let timer = 0;

export function showIntro() {
  window.clearTimeout(timer);
  holds++;
  if (el?.hidden) {
    // the shards only fly in once
    el.classList.add('intro-again');
    el.hidden = false;
  }
  el?.classList.remove('intro-out');
}

export function hideIntro() {
  holds--;
  window.clearTimeout(timer);
  // the next screen may have something to load too
  timer = window.setTimeout(() => {
    if (holds > 0 || !el) return;
    el.classList.add('intro-out');
    timer = window.setTimeout(() => (el.hidden = true), 600);
  }, 80);
}
