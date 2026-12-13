import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "danger" | "ghost";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  small?: boolean;
  children: ReactNode;
}

/** A plain button for the admin console (the game's pixel buttons stay out of it). */
export function Button({ variant = "secondary", small = false, className = "", children, ...rest }: Props) {
  const cls = `adm-btn adm-btn--${variant}${small ? " adm-btn--sm" : ""} ${className}`.trim();
  return (
    <button type="button" className={cls} {...rest}>
      {children}
    </button>
  );
}
