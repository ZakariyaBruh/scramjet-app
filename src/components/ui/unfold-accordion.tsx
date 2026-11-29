'use client';

import React, { useId, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';
import { motionTransitions } from '../../lib/motion-tokens';

export interface UnfoldAccordionItem {
  id: string;
  title: string;
  subtitle?: string;
  content: React.ReactNode;
}

export interface UnfoldAccordionProps {
  items: UnfoldAccordionItem[];
  /** Allow multiple items to be open at once */
  allowMultiple?: boolean;
  /** Default open item ids */
  defaultOpen?: string[];
  /** Open item ids, when the page controls them (for example to open one from a link). */
  open?: string[];
  onOpenChange?: (ids: string[]) => void;
  /**
   * Heading level of each item's title: one below the heading that introduces
   * the list, so screen reader users can jump between the questions.
   */
  headingLevel?: 2 | 3 | 4;
  className?: string;
}

/**
 * UnfoldAccordion (EasyUI) — content unfolds with the chevron and spacing
 * moving together. The chevron rotates 180°, while the content area expands
 * its height. The spacing between the title and content collapses with a
 * tighter timing so the content slides up into place alongside the chevron
 * rotation, producing a "single motion" feel.
 *
 * Restyled for Moonday: it reads the project's own colour tokens (the
 * original pointed at tokens this project doesn't define, so its hover state
 * and text colours silently did nothing), titles are headings, the trigger
 * and panel are linked for assistive technology, and the focus ring sits
 * inside the trigger so the container's clipping can't hide it.
 */
export const UnfoldAccordion: React.FC<UnfoldAccordionProps> = ({
  items,
  allowMultiple = false,
  defaultOpen = [],
  open,
  onOpenChange,
  headingLevel = 3,
  className,
}) => {
  const uid = useId();
  const [inner, setInner] = useState<string[]>(defaultOpen);
  const openIds = open ?? inner;
  const setOpenIds = (update: (prev: string[]) => string[]) => {
    const next = update(openIds);
    if (open === undefined) setInner(next);
    onOpenChange?.(next);
  };
  const Heading = `h${headingLevel}` as 'h2' | 'h3' | 'h4';

  const toggle = (id: string) => {
    if (allowMultiple) {
      setOpenIds((prev) =>
        prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
      );
    } else {
      setOpenIds((prev) => (prev.includes(id) ? [] : [id]));
    }
  };

  return (
    <div
      className={cn(
        'w-full flex flex-col divide-y divide-border rounded-xl border border-border bg-secondary overflow-hidden',
        className
      )}
    >
      {items.map((item) => {
        const isOpen = openIds.includes(item.id);
        const buttonId = `${uid}-${item.id}-trigger`;
        const panelId = `${uid}-${item.id}-panel`;
        return (
          <div key={item.id}>
            <Heading className="m-0 font-normal">
              <button
                id={buttonId}
                type="button"
                onClick={() => toggle(item.id)}
                aria-expanded={isOpen}
                // The panel only exists while open, so only then is there
                // something to point at.
                aria-controls={isOpen ? panelId : undefined}
                className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-base font-medium text-foreground outline-none transition-colors hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-solid focus-visible:outline-[var(--night)]"
              >
                <span>
                  <span className="block">{item.title}</span>
                  {item.subtitle && (
                    <span className="mt-0.5 block text-sm font-normal text-muted-foreground">
                      {item.subtitle}
                    </span>
                  )}
                </span>

                <motion.span
                  aria-hidden="true"
                  animate={{ rotate: isOpen ? 180 : 0 }}
                  transition={motionTransitions.springSnappy}
                  className="ml-2 inline-flex shrink-0 text-muted-foreground"
                >
                  <ChevronDown className="size-4" />
                </motion.span>
              </button>
            </Heading>

            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  key="content"
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={motionTransitions.springGentle}
                  className="overflow-hidden"
                >
                  {/* Inner motion moves the spacing between the title and the
                      content together with the height: when closed, no extra
                      padding; when open, the content slides up into place. */}
                  <motion.div
                    initial={{ y: -4, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: -4, opacity: 0 }}
                    transition={{
                      // Slightly faster than the height transition so the
                      // content "leads" the chevron by a hair.
                      duration: 0.28,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="px-4 pb-4 pt-0 text-[0.9375rem] leading-relaxed text-muted-foreground"
                  >
                    {item.content}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
};
