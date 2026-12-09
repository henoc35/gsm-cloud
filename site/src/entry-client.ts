import './styles.css';

// The HTML is fully prerendered. React only loads when the page holds an interactive
// island (price calculator, "Copy" button): other pages run no JS.
if (document.querySelector('[data-island]')) {
  void import('./islands/hydrate').then((m) => m.hydrateIslands());
}

// Contact form of the hosting providers page: small script without React, loaded on that page only.
if (document.querySelector('form[data-contact-form]')) {
  void import('./contact-form').then((m) => m.initContactForms());
}
