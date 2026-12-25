import { Link } from "react-router-dom";
import { HouseLineIcon } from "@phosphor-icons/react/dist/csr/HouseLine";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";

import { PageError } from "@/components/page-error";
import { Button } from "@/components/ui/button";

export default function NotFoundPage() {
  return (
    <PageError icon={MagnifyingGlassIcon} title="找不到这个页面" description="请检查网址，或返回首页继续浏览。">
      <Button size="lg" asChild>
        <Link to="/"><HouseLineIcon aria-hidden="true" /><span>返回首页</span></Link>
      </Button>
    </PageError>
  );
}
