// theme before first paint, so dark mode doesn't flash white
try {
  var t = localStorage.getItem('rs:theme');
  if (t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
} catch (e) {}
