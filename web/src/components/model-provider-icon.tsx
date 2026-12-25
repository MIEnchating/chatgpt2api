import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { modelProviders, type ModelProvider } from "@/lib/model-providers";
import { cn } from "@/lib/utils";

export function ModelProviderIcon({ provider, className }: { provider?: ModelProvider; className?: string }) {
  if (!provider) return <SquaresFourIcon aria-hidden="true" className={cn("size-5 shrink-0", className)} />;
  const brand = modelProviders[provider];
  return <img src={`/providers/${brand.icon}.svg`} alt={brand.name} data-tooltip={brand.name} draggable={false}
    className={cn("size-5 shrink-0 object-contain", "monochrome" in brand && brand.monochrome && "dark:invert", className)} />;
}
