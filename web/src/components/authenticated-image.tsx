"use client";

import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";

import { ImageBrokenIcon as ImageOff } from "@phosphor-icons/react/dist/csr/ImageBroken";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ImgHTMLAttributes } from "react";

import {
  fetchCachedAuthenticatedImage,
  fetchAuthenticatedImageBlob,
  releaseCachedAuthenticatedImage,
  resolveImageRequestURL,
  retainCachedAuthenticatedImage,
  shouldUseAuthenticatedImageFallback,
} from "@/lib/authenticated-image";
import { cn } from "@/lib/utils";

type AuthenticatedImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src: string;
  placeholderClassName?: string;
  retryable?: boolean;
};

function positiveNumericDimension(value: string | number | undefined) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}

export function AuthenticatedImage({ alt, className, placeholderClassName, src, style, retryable = false, ...props }: AuthenticatedImageProps) {
  const [objectSrc, setObjectSrc] = useState("");
  const [fallbackToDirectSrc, setFallbackToDirectSrc] = useState(false);
  const [retainedCacheKey, setRetainedCacheKey] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState({ src, version: 0 });
  const retryVersion = retry.src === src ? retry.version : 0;
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const [isVisible, setIsVisible] = useState(props.loading !== "lazy");
  const directSrc = useMemo(() => {
    if (!src) {
      return "";
    }
    try {
      return resolveImageRequestURL(src);
    } catch {
      return src;
    }
  }, [src]);
  const shouldFetchWithAuth = useMemo(() => shouldUseAuthenticatedImageFallback(src), [src]);

  useEffect(() => {
    setIsVisible(props.loading !== "lazy");
  }, [props.loading, src]);

  useEffect(() => {
    if (props.loading !== "lazy" || isVisible || typeof IntersectionObserver === "undefined") return;
    const element = containerRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "200px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [isVisible, props.loading]);

  useEffect(() => {
    setLoadFailed(false);
    setFallbackToDirectSrc(false);
    if (!shouldFetchWithAuth || !isVisible) {
      setObjectSrc("");
      setRetainedCacheKey("");
      return;
    }

    let active = true;
    let activeCacheKey = "";
    if (retryVersion > 0) {
      const controller = new AbortController();
      let temporaryURL = "";
      setObjectSrc("");
      setRetainedCacheKey("");
      void fetchAuthenticatedImageBlob(src, controller.signal, true).then(blob => {
        if (!active) return;
        temporaryURL = URL.createObjectURL(blob);
        setObjectSrc(temporaryURL);
      }).catch(() => { if (active) { setLoadFailed(true); setFallbackToDirectSrc(true); } });
      return () => { active = false; controller.abort(); if (temporaryURL) URL.revokeObjectURL(temporaryURL); };
    }
    const cached = retainCachedAuthenticatedImage(src);
    if (cached) {
      activeCacheKey = cached.key;
      setObjectSrc(cached.objectURL);
      setRetainedCacheKey(cached.key);
      return () => {
        active = false;
        releaseCachedAuthenticatedImage(activeCacheKey);
      };
    }
    setObjectSrc("");
    setRetainedCacheKey("");

    void fetchCachedAuthenticatedImage(src)
      .then((image) => {
        if (!active) {
          releaseCachedAuthenticatedImage(image.key);
          return;
        }
        if (activeCacheKey && activeCacheKey !== image.key) {
          releaseCachedAuthenticatedImage(activeCacheKey);
        }
        activeCacheKey = image.key;
        setObjectSrc(image.objectURL);
        setRetainedCacheKey(image.key);
      })
      .catch(() => {
        if (active) {
          setFallbackToDirectSrc(true);
        }
      });

    return () => {
      active = false;
      if (activeCacheKey) {
        releaseCachedAuthenticatedImage(activeCacheKey);
      }
    };
  }, [isVisible, shouldFetchWithAuth, src, retryVersion]);

  const displaySrc = shouldFetchWithAuth ? objectSrc || (fallbackToDirectSrc ? directSrc : "") : directSrc;
  const showPlaceholder = shouldFetchWithAuth && !displaySrc;
  const showFailurePlaceholder = !displaySrc || loadFailed;
  const width = positiveNumericDimension(props.width);
  const height = positiveNumericDimension(props.height);
  const placeholderStyle: CSSProperties = {
    ...style,
    ...(width > 0 && height > 0 ? { aspectRatio: `${width} / ${height}` } : {}),
  };

  if (showPlaceholder || showFailurePlaceholder) {
    return (
      <span
        ref={containerRef}
        className={cn(className, "flex min-h-24 min-w-0 w-full items-center justify-center bg-muted text-muted-foreground", placeholderClassName)}
        style={placeholderStyle}
        role={alt ? "img" : undefined}
        aria-label={typeof alt === "string" && alt ? alt : undefined}
      >
        {showPlaceholder && !loadFailed ? (
          <Spinner className="size-5 animate-spin" aria-hidden="true" />
        ) : (
          <span className="flex max-w-full flex-col items-center gap-2 p-2 text-center text-xs leading-5 font-medium text-muted-foreground">
            <ImageOff className="size-4" aria-hidden="true" />
            图片加载失败
            {retryable && src ? <Button type="button" size="sm" variant="outline" className="relative z-20" onPointerDown={event => event.stopPropagation()} onClick={event => {
              event.preventDefault(); event.stopPropagation();
              setRetry(current => ({ src, version: current.src === src ? current.version + 1 : 1 }));
            }}>重新加载</Button> : null}
          </span>
        )}
      </span>
    );
  }

  return (
    <img
      key={`${src}:${retryVersion}`}
      {...props}
      src={displaySrc}
      alt={alt}
      className={className}
      style={style}
      data-authenticated-image-cache-key={retainedCacheKey || undefined}
      onError={(event) => {
        setLoadFailed(true);
        props.onError?.(event);
      }}
    />
  );
}
