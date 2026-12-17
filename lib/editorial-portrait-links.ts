import { petStylePath, petStyles } from "./pet-portrait-styles";

export const PET_STYLE_COMPARISON_ARTICLE = "dog-painting-styles-watercolor-vs-oil-vs-renaissance";
export const BAROQUE_ARTICLE = "baroque-pet-portraits-drama-depth-and-old-master-light";

const baroqueStyle = petStyles.find((style) => style.slug === "baroque")!;

export function editorialPortraitLink(slug: string) {
  if (slug === BAROQUE_ARTICLE || slug === "royal-pet-portraits-transform-your-pet-into-royalty") {
    return { href: petStylePath(baroqueStyle), label: "See Baroque Royalty examples" };
  }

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
