export const BAROQUE_PET_LIGHTING =
  "Keep Baroque chiaroscuro and the scene's period costume. Place a muted midtone behind the head and add a soft edge light along the ears and shoulders so the coat silhouette is distinct. Keep both eyes and the muzzle readable. Preserve the true coat color and markings.";

export type PetComposition = "natural" | "baroque";

export function petCompositionForStyle(subjectType: string, variant?: string): PetComposition | undefined {
  if (subjectType !== "pet") return;
  if (variant === "watercolor" || variant === "oil-painting") return "natural";
  if (variant === "baroque") return "baroque";
}
