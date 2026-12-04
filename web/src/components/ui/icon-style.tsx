import type { ReactNode } from "react";
import { IconContext } from "@phosphor-icons/react/dist/lib/context";

const iconStyle = { size: 24, weight: "regular" } as const;

export function IconStyleProvider({ children }: { children: ReactNode }) {
  return <IconContext.Provider value={iconStyle}>{children}</IconContext.Provider>;
}
