const GALLERY = "https://images.imagecrafter.app/gallery/v4";

export const petExamples = [
  { slug: "d-cat-orange", name: "Orange tabby" },
  { slug: "d-dog-corgi", name: "Corgi" },
] as const;

export const petStyles = [
  {
    slug: "oil-painting",
    name: "Oil on Canvas",
    character: "Soft light and visible brushwork",
    pack: "fine-art",
    variant: "oil-painting",
    title: "Custom Oil Painting Pet Portrait",
    description: "Soft light, visible brushwork, and a quiet background. A close-up keeps the expression and coat markings in view.",
    composition: "This style puts your pet’s face and shoulders at the center of a soft, painterly composition. The background becomes quieter so the gaze, ear shape, and coat pattern can carry the portrait.",
    photoTip: "Choose a close, eye-level photo with soft light from a nearby window. For a dark coat, check that the eyes and muzzle are visible. For a pale coat, avoid bright sunlight that washes out the fur.",
    exampleDetail: "Look at the tabby’s forehead stripes and the corgi’s white blaze. Those markings help you judge the likeness when you compare your preview to the original.",
  },
  {
    slug: "watercolor",
    name: "Watercolor",
    character: "Light washes on textured paper",
    pack: "fine-art",
    variant: "watercolor",
    title: "Custom Watercolor Pet Portrait",
    description: "Soft color washes, visible paper texture, and space around the portrait. A lighter treatment that keeps the face in focus.",
    composition: "Transparent washes soften the edges of the portrait, leaving room for the paper to show through. The strongest detail is around the eyes and markings, with a light background that keeps the focus on your pet.",
    photoTip: "Use a sharp photo in even natural light, with some room around the ears. If your pet has dark fur, choose a photo where you can still see the eyes, nose, and coat texture.",
    exampleDetail: "Compare the original coat pattern with the painted version. Look at the tabby’s forehead stripes and the corgi’s white blaze first, then check the shape of the eyes and ears.",
  },
  {
    slug: "baroque",
    name: "Baroque Royalty",
    character: "Formal costume and dramatic light",
    pack: "royal-gallery",
    variant: "baroque",
    title: "Custom Baroque Royalty Pet Portrait",
    description: "Dramatic shadows, rich fabric, and a formal pose. Choose a clear photo where you can see both eyes and the shape of the ears.",
    composition: "Directional light, dark backgrounds, and formal costume give this style its drama. The generator may change the pose and add clothing to create the composition, while the face and coat markings anchor the likeness.",
    photoTip: "Use a clear photo showing your pet’s entire head, both eyes, and some shoulders. A face partly hidden by a blanket or a sharply cropped ear gives the generator less information to work with.",
    exampleDetail: "Compare the red velvet on the tabby with the blue fabric on the corgi. The costume and palette can vary with the photo. Your own preview shows what the generator chose before you buy.",
  },
] as const;

export type PetStyle = (typeof petStyles)[number];
type PetExample = (typeof petExamples)[number];

export function petStylePath(style: PetStyle) {
  return `/pet-portraits/styles/${style.slug}`;
}

export function petStylePreviewPath(style: PetStyle) {
  return `/portraits/create?${new URLSearchParams({ pack: style.pack, variant: style.variant })}`;
}

export function petArtworkUrl(subject: PetExample, style: PetStyle) {
  if (style.variant === "oil-painting" && subject.slug === "d-cat-orange") {
    return "/marketing/pet-portraits/oil-painting/d-cat-orange.webp";
  }
  if (style.variant === "watercolor") return `/marketing/pet-portraits/watercolor/${subject.slug}.webp`;
  return `${GALLERY}/after/${subject.slug}--${style.variant}.jpg`;
}

export function petSourceUrl(subject: PetExample) {
  return `${GALLERY}/before/${subject.slug}.jpg`;
}
