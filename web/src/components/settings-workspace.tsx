import type { ReactNode } from "react";
import { SectionNavigation } from "@/components/section-navigation";
import type { SettingsNavigationItem } from "@/lib/settings-navigation";

export function SettingsWorkspace({ activeId, children, items, title }: { activeId: string; children: ReactNode; items: SettingsNavigationItem[]; title: string }) {
  return <div data-settings-workspace className="flex h-full min-h-0 min-w-0 flex-col md:flex-row">
    <SectionNavigation items={items} activeId={activeId} title={title} />
    <section id={activeId} aria-label={items.find((item) => item.id === activeId)?.label} className="min-h-0 min-w-0 flex-1 p-page max-md:peer-data-[open=true]:hidden md:px-7 xl:px-10 xl:py-8 [@media(max-height:540px)]:py-2">
      <div data-settings-content className="@container/settings mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col">
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </section>
  </div>;
}
