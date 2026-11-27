import { useEffect, useState } from "react";
import { GENERIC_ICONS } from "./genericIcons.generated";
import { ThemeIcon } from "../customization/icons/ThemeIcon";

// The brand subset loads once, after the first Home commit, and is shared by every slot.
let loaded = null, pending = null;
const listeners = new Set();
function loadBrands() {
  if (loaded || pending) return;
  pending = import("./brandIcons.generated").then((m) => { loaded = { BRAND_ICONS: m.BRAND_ICONS, PACKAGE_TO_SLUG: m.PACKAGE_TO_SLUG }; listeners.forEach((l) => l(loaded)); })
    .catch(() => { /* Generic icons stay; no retry loop. */ });
}

/** Brand data once loaded, otherwise null. Never blocks rendering. */
export function useBrandIcons() {
  const [brands, setBrands] = useState(loaded);
  useEffect(() => { if (loaded) { setBrands(loaded); return undefined; } listeners.add(setBrands); loadBrands(); return () => { listeners.delete(setBrands); }; }, []);
  return brands;
}

const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" };

export default function PinIcon({ icon, className, semantic, packageName }) {
  return <ThemeIcon semantic={semantic} packageName={packageName} className={className}
    fallback={<DefaultPinIcon icon={icon} className={className} />} />;
}

function DefaultPinIcon({ icon, className }) {
  const brands = useBrandIcons();
  const data = (icon?.type === "brand" ? brands?.BRAND_ICONS?.[icon.slug] : null)
    || (icon?.type === "generic" ? GENERIC_ICONS[icon.name] : null) || GENERIC_ICONS["app-window"];
  const paint = data.mode === "stroke" ? STROKE : { fill: "currentColor" };
  return (
    <svg className={className} width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...paint}>
      {data.d.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}
