import './styles.css';

// Le HTML est entièrement prérendu. React n'est chargé que si la page contient un îlot
// interactif (calculatrice de prix, bouton « Copier ») : les autres pages n'exécutent aucun JS.
if (document.querySelector('[data-island]')) {
  void import('./islands/hydrate').then((m) => m.hydrateIslands());
}

// Formulaire de contact de la page « Hébergeurs » : petit script sans React, chargé seulement sur cette page.
if (document.querySelector('form[data-contact-form]')) {
  void import('./contact-form').then((m) => m.initContactForms());
}
