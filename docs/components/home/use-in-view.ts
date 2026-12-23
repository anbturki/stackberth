"use client";
import { type RefObject, useEffect, useState } from "react";

const VISIBLE_SHARE = 0.2;

export function useInView(ref: RefObject<Element | null>) {
  const [isInView, setIsInView] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setIsInView(true);
        observer.disconnect();
      },
      { threshold: VISIBLE_SHARE },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return isInView;
}
