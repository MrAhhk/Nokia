import { createContext, useContext } from "react";
import { glyphs } from "./glyphs";
import { resolveIconSemantic } from "./iconSemantics";
import "./themeIcons.css";

export const IconThemeContext = createContext({ iconSet: "default", colorMode: "auto" });

const styles = {
  classic: { weight: 2, join: "miter" },
  s40: { weight: 1.9, join: "round", radius: 4 },
  s60: { weight: 1.8, join: "round", radius: 9 },
};

export function ThemeIcon({ semantic, packageName, fallback, children, className }) {
  const { iconSet, colorMode } = useContext(IconThemeContext);
  const style = Object.prototype.hasOwnProperty.call(styles, iconSet) ? styles[iconSet] : null;
  if (!style) return fallback ?? children ?? null;

  const name = resolveIconSemantic(semantic, packageName);
  const glyph = Object.prototype.hasOwnProperty.call(glyphs, name) ? glyphs[name] : null;
  if (!glyph) return fallback ?? children ?? null;

  const [path, color] = glyph;
  const colored = colorMode === "original" && style.radius;
  return (
    <svg className={className} width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"
      data-theme-icon={name} data-icon-set={iconSet}>
      {style.radius && (
        <rect x="1.5" y="1.5" width="21" height="21" rx={style.radius}
          fill={colored ? color : "none"}
          stroke={colored ? "none" : "currentColor"}
          strokeWidth="1.5" />
      )}
      <path d={path} fill="none" stroke={colored ? "#ffffff" : "currentColor"}
        strokeWidth={style.weight}
        strokeLinecap={iconSet === "classic" ? "square" : "round"}
        strokeLinejoin={style.join}
        strokeMiterlimit="2"
        vectorEffect="non-scaling-stroke"
        transform={style.radius ? "translate(4.2 4.2) scale(0.65)" : undefined} />
    </svg>
  );
}
