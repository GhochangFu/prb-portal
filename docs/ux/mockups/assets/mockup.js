// Behaviour of the mockups only: text size, contrast, the phone menus and the display settings.
// The product code (Phase B) does the same with server-rendered state and no inline script.
(function () {
  var root = document.documentElement;
  var store = window.sessionStorage;
  var size = store.getItem('ux-size');
  var theme = store.getItem('ux-theme');
  if (size) root.style.fontSize = size + '%';
  if (theme && !root.hasAttribute('data-theme')) root.setAttribute('data-theme', theme);

  function press(group, button) {
    group.querySelectorAll('button').forEach(function (b) {
      b.setAttribute('aria-pressed', b === button ? 'true' : 'false');
    });
  }
  document.querySelectorAll('[data-size]').forEach(function (b) {
    if (size)
      b.setAttribute('aria-pressed', b.getAttribute('data-size') === size ? 'true' : 'false');
    b.addEventListener('click', function () {
      root.style.fontSize = b.getAttribute('data-size') + '%';
      store.setItem('ux-size', b.getAttribute('data-size'));
      press(b.parentElement, b);
    });
  });
  document.querySelectorAll('[data-theme-set]').forEach(function (b) {
    var current = root.getAttribute('data-theme') || 'light';
    b.setAttribute('aria-pressed', b.getAttribute('data-theme-set') === current ? 'true' : 'false');
    b.addEventListener('click', function () {
      var value = b.getAttribute('data-theme-set');
      if (value === 'light') root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', value);
      store.setItem('ux-theme', value);
      press(b.parentElement, b);
    });
  });
  document.querySelectorAll('[aria-controls]').forEach(function (b) {
    var target = document.getElementById(b.getAttribute('aria-controls'));
    if (!target || b.getAttribute('role') === 'tab') return;
    b.addEventListener('click', function () {
      var open = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
      target.classList.toggle('is-open', open);
    });
  });
})();
