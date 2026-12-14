import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { HouseLineIcon } from "@phosphor-icons/react/dist/csr/HouseLine";
import { FilmSlateIcon } from "@phosphor-icons/react/dist/csr/FilmSlate";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { ShieldCheckIcon } from "@phosphor-icons/react/dist/csr/ShieldCheck";
import { ImagesIcon } from "@phosphor-icons/react/dist/csr/Images";
import { FlowArrowIcon } from "@phosphor-icons/react/dist/csr/FlowArrow";
import { UsersIcon } from "@phosphor-icons/react/dist/csr/Users";

const navigationIcons = {
  home: HouseLineIcon,
  motion: FilmSlateIcon,
  canvas: SquaresFourIcon,
  workflow: FlowArrowIcon,
  material: BooksIcon,
  asset: ImagesIcon,
  users: UsersIcon,
  shield: ShieldCheckIcon,
  logs: ListBulletsIcon,
  settings: GearSixIcon,
};

export type NavigationIconName = keyof typeof navigationIcons;

export function NavigationIcon({ name, active = false, className }: { name: NavigationIconName; active?: boolean; className?: string }) {
  const Icon = navigationIcons[name];
  return <Icon className={className} weight={active ? "fill" : "regular"} aria-hidden="true" />;
}
