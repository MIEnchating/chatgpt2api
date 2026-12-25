import { Component, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { HouseLineIcon } from "@phosphor-icons/react/dist/csr/HouseLine";

import { PageError, PageErrorRetry } from "@/components/page-error";
import { Button } from "@/components/ui/button";

export class RouteErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <PageError title="页面暂时无法显示" description="请重新加载页面，或稍后再试。">
        <Button variant="outline" size="lg" asChild>
          <Link to="/"><HouseLineIcon aria-hidden="true" /><span>返回首页</span></Link>
        </Button>
        <PageErrorRetry onClick={() => window.location.reload()}>重新加载</PageErrorRetry>
      </PageError>
    );
  }
}
