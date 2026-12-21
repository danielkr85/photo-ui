// Applies the saved theme and palette before Angular starts (no white flash). Keep in sync with ThemeService.
// A separate file (not an inline script) so the Content-Security-Policy can stay at script-src 'self'.
(function () {
  var theme;
  try {
    theme = localStorage.getItem('photos-theme');
  } catch (e) {}
  if (theme !== 'light' && theme !== 'dark') {
    theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-bs-theme', theme);

  var palette;
  try {
    palette = localStorage.getItem('photos-palette');
  } catch (e) {}
  if (palette !== 'ocean' && palette !== 'meadow') {
    palette = 'sunset';
  }
  document.documentElement.setAttribute('data-palette', palette);
})();
