import { Spinner } from "@/components/ui/spinner";

export function SpecialNodeLoading() {
  return <div className="absolute inset-0 grid place-items-center bg-black/35 text-white"><Spinner className="size-7 animate-spin" /></div>;
}
