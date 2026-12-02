import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { handleOutboundClick } from '@/lib/externalLinks';

// ------------------------------------------------------------------
// `ExternalAnchor` — the only way to render a link that leaves the
// app (ERD §15.15). Opens in the system browser on desktop and in a
// new tab on the web. Use it instead of a bare `<a target="_blank">`.
// ------------------------------------------------------------------

export interface ExternalAnchorProps
  extends Omit<
    AnchorHTMLAttributes<HTMLAnchorElement>,
    'href' | 'target' | 'rel' | 'onClick'
  > {
  href: string;
  children: ReactNode;
}

export function ExternalAnchor({ href, children, ...rest }: ExternalAnchorProps) {
  return (
    <a
      {...rest}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => handleOutboundClick(event, href)}
    >
      {children}
    </a>
  );
}
