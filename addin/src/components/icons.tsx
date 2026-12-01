import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

const Svg = ({ size = 24, children, ...rest }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>
    {children}
  </svg>
);

export const IconText = (p: P) => (
  <Svg {...p}><path d="M5 6V4h14v2M12 4v16M9 20h6" /></Svg>
);
export const IconLine = (p: P) => (
  <Svg {...p}>
    <circle cx="6" cy="8" r="2" fill="currentColor" /><path d="M8 8h9a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h11" />
    <circle cx="18" cy="20" r="0.5" />
  </Svg>
);
export const IconRect = (p: P) => (
  <Svg {...p}><path d="M7 3v18M17 3v18M3 7h18M3 17h18" /></Svg>
);
export const IconEllipse = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="4" r="1.6" fill="#fff" /><circle cx="20" cy="12" r="1.6" fill="#fff" />
    <circle cx="12" cy="20" r="1.6" fill="#fff" /><circle cx="4" cy="12" r="1.6" fill="#fff" />
  </Svg>
);
export const IconPen = (p: P) => (
  <Svg {...p}>
    <path d="M14 3l7 7-3 1-3 6-11 4 4-11 6-3 0 0z" /><path d="M4 21l6-6" /><circle cx="11.5" cy="12.5" r="1.4" />
  </Svg>
);
export const IconCursor = (p: P) => (
  <Svg {...p}><path d="M5 3l14 7-6 2-2 6L5 3z" fill="currentColor" /></Svg>
);
export const IconImage = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" />
    <path d="M21 15l-5-5-11 11" />
  </Svg>
);
export const IconBarcode = (p: P) => (
  <Svg {...p}>
    <path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3" />
    <path d="M7 8v8M10 8v8M12.5 8v8M15 8v8M17 8v8" strokeWidth={1.4} />
  </Svg>
);
export const IconMenu = (p: P) => (
  <Svg {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Svg>
);
export const IconPlusCircle = (p: P) => (
  <svg width={p.size ?? 24} height={p.size ?? 24} viewBox="0 0 24 24" aria-hidden {...p}>
    <circle cx="12" cy="12" r="10" fill="#00a36a" />
    <path d="M12 7.5v9M7.5 12h9" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" />
  </svg>
);
export const IconFolder = (p: P) => (
  <svg width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" aria-hidden {...p}>
    <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z" fill="#292929" />
  </svg>
);
export const IconChevronDown = (p: P) => (
  <Svg size={16} {...p}><path d="M6 9l6 6 6-6" /></Svg>
);
export const IconChevronUp = (p: P) => (
  <Svg size={16} {...p}><path d="M6 15l6-6 6 6" /></Svg>
);
export const IconTrash = (p: P) => (
  <Svg size={18} {...p}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></Svg>
);
export const IconTemplate = (p: P) => (
  <svg width={81} height={81} viewBox="0 0 81 81" fill="none" aria-hidden {...p}>
    <rect x="9" y="7" width="22" height="67" rx="5" stroke="#00a36a" strokeWidth="3.5" />
    <path d="M42 14h30M42 29h30M42 44h30M42 59h30" stroke="#00a36a" strokeWidth="3.5" strokeLinecap="round" />
  </svg>
);
export const IconAlign = ({ kind, ...p }: P & { kind: "left" | "center" | "right" | "justify" }) => {
  const rows: Record<string, [number, number][]> = {
    left: [[4, 20], [4, 15], [4, 11]],
    center: [[4, 20], [7, 17], [10, 14]],
    right: [[4, 20], [9, 20], [13, 20]],
    justify: [[4, 20], [4, 20], [4, 20]],
  };
  return (
    <Svg {...p}>
      {rows[kind].map(([a, b], i) => <path key={i} d={`M${a} ${7 + i * 5}h${b - a}`} />)}
    </Svg>
  );
};
