import { useState } from "preact/hooks";
import type { Category } from "../lib/types";
import { Icon } from "./Icon";

interface ServiceLogoProps {
  service: string | null;
  name: string;
  category: Category;
  size?: number;
}

const source = (service: string) =>
  service.startsWith("app:") ? `/brand/${service.slice(4)}` : `/logos/${service}.webp`;

/** The company's logo, or the category icon without one. Decorative: always shown next to the name. */
export function ServiceLogo({ service, category, size = 44 }: ServiceLogoProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const box = { width: `${size}px`, height: `${size}px` };

  if (!service || service === failed) {
    return <span class="logo" style={box} aria-hidden="true"><Icon name={category} size={Math.round(size * 0.55)} /></span>;
  }
  // The edge is an outline, since a shadow inside the tile would be hidden behind the picture.
  const edge = { outline: "1px solid color-mix(in srgb, var(--ink) 12%, transparent)", outlineOffset: "-1px", borderRadius: "26%" };
  return (
    <span class="logo" style={box} aria-hidden="true">
      <img key={service} loading="lazy" decoding="async" alt="" width={size} height={size} src={source(service)}
        style={{ ...box, ...edge, objectFit: "cover" }} onError={() => setFailed(service)} />
    </span>
  );
}
