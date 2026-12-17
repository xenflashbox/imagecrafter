export function editorialPortraitLink(slug: string) {
  if (/memorial|rainbow-bridge|pet-loss|passed-away/.test(slug)) {
    return { href: "/memorial", label: "Explore memorial portraits" };
  }

  if (/gift|wedding|mothers-day/.test(slug)) {
    return { href: "/portrait-gifts", label: "Explore portrait gifts" };
  }

  if (/two-pets-in-one-portrait|pet-portraits?|dog-portraits?|cat-portraits?|dog-paintings?|cat-paintings?/.test(slug)) {
    return { href: "/pet-portraits#pet-styles", label: "Browse pet portrait styles" };
  }

  return { href: "/", label: "Explore ImageCrafter" };
}
