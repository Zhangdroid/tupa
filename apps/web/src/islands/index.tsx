// The Liquid Glass components the pages use (components/liquid-glass, copied
// from github.com/bilalgursen/liquid-glass). Each island is rendered to HTML
// at build time by components/Island.astro and hydrated in the browser by
// scripts/islands.ts, from a script file: the Content-Security-Policy refuses
// inline scripts, so Astro's own client:* islands are not used.
//
// Props cross from the page to the browser as JSON. Markup the page writes
// itself (a card's content, an answer) arrives as `html`: the browser reads it
// back from the page instead of carrying it twice.

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { GlassButton, GlassCard } from '../components/liquid-glass';
import {
  GlassAccordion,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionTrigger,
  createAccordionController,
} from '../components/liquid-glass/glass-accordion';

/** Marks the element whose inner HTML the page wrote. */
export const HTML_SLOT = 'data-island-html';

function Html({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={`island-html ${className ?? ''}`}
      {...{ [HTML_SLOT]: '' }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

type CardProps = {
  html: string;
  className?: string;
  /** Glass over the night band or a sky. */
  tone?: 'page' | 'night';
  /**
   * Repaint what is behind every frame, for content that moves behind it.
   * `scroll`: only while the page scrolls, for glass the page scrolls under.
   */
  live?: boolean | 'scroll';
  role?: string;
  'aria-labelledby'?: string;
  'aria-label'?: string;
  'aria-hidden'?: boolean;
};

/** GlassCard: frosted glass that holds a block of the page. */
/** Over the night band, a darker, clearer glass, so its light text reads. */
const NIGHT = { tint: 0.14, blur: 8 };

/** How long after the last scroll event the page counts as still. */
const SCROLL_REST_MS = 200;

/** Whether the page is scrolling now. */
function useScrolling(watch: boolean) {
  const [scrolling, setScrolling] = useState(false);
  useEffect(() => {
    if (!watch) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      setScrolling(true);
      clearTimeout(timer);
      timer = setTimeout(() => setScrolling(false), SCROLL_REST_MS);
    };
    addEventListener('scroll', onScroll, { passive: true });
    return () => {
      removeEventListener('scroll', onScroll);
      clearTimeout(timer);
    };
  }, [watch]);
  return scrolling;
}

function Card({ html, className, tone = 'page', live = false, ...rest }: CardProps) {
  const scrolling = useScrolling(live === 'scroll');
  return (
    <GlassCard
      className={`lg-card ${tone} ${className ?? ''}`}
      live={live === true || scrolling}
      {...(tone === 'night' ? NIGHT : {})}
      {...rest}
    >
      <Html html={html} className="lg-card-body" />
    </GlassCard>
  );
}

type LinkButtonProps = {
  href: string;
  label: string;
  /** `primary` is tinted with the accent; `clear` bends the page. */
  tone?: 'primary' | 'clear';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  current?: boolean;
};

/** GlassButton on a link. */
function LinkButton({
  href,
  label,
  tone = 'clear',
  size = 'lg',
  className,
  current,
}: LinkButtonProps) {
  return (
    <GlassButton
      asChild
      material={tone === 'primary' ? 'tinted' : 'clear'}
      size={size}
      className={`lg-button ${tone} ${className ?? ''}`}
    >
      <a href={href} aria-current={current === true ? 'page' : undefined}>
        {label}
      </a>
    </GlassButton>
  );
}

const COPIED_FOR_MS = 1800;

/** useSyncExternalStore's subscribe, for a value that never changes. */
const noChanges = () => () => {};

type CopyButtonProps = {
  value: string;
  /** What is copied, for screen readers: "Copy the server URL". */
  label: string;
};

/** GlassButton that copies a value. It shows only where the clipboard is there to use. */
function CopyButton({ value, label }: CopyButtonProps) {
  // Hidden in the page as built, shown once the browser has a clipboard.
  const usable = useSyncExternalStore(
    noChanges,
    () => navigator.clipboard !== undefined,
    () => false,
  );
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');

  useEffect(() => {
    if (copied === 'no') return undefined;
    const timer = setTimeout(() => setCopied('no'), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <span className="lg-copy" hidden={!usable}>
      <GlassButton
        size="sm"
        className="lg-button clear"
        aria-label={label}
        onClick={() => {
          navigator.clipboard.writeText(value).then(
            () => setCopied('yes'),
            () => setCopied('failed'),
          );
        }}
      >
        {copied === 'yes' ? 'Copied' : 'Copy'}
      </GlassButton>
      <span className="visually-hidden" role="status">
        {copied === 'yes'
          ? 'Copied to the clipboard.'
          : copied === 'failed'
            ? 'Couldn’t copy. Select the text instead.'
            : ''}
      </span>
    </span>
  );
}

type FaqProps = {
  /** Each question with its answer's HTML; `id` lets a link open it (/support#data). */
  items: { id: string; question: string; answer: string }[];
  className?: string;
};

/** GlassAccordion of questions: tiles that part to let one answer open. */
function Faq({ items, className }: FaqProps) {
  const controller = useMemo(() => createAccordionController(), []);
  // A link to a question (/support#delete) opens it.
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!items.some((item) => item.id === id)) return;
    controller.setValue([id]);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  }, [controller, items]);
  return (
    <GlassAccordion
      variant="tiles"
      keepMounted
      hiddenUntilFound
      controller={controller}
      className={`lg-faq ${className ?? ''}`}
    >
      {items.map((item) => (
        <GlassAccordionItem key={item.id} value={item.id} id={item.id}>
          <GlassAccordionTrigger className="lg-faq-question">{item.question}</GlassAccordionTrigger>
          <GlassAccordionContent className="lg-faq-answer">
            <div className="island-html" dangerouslySetInnerHTML={{ __html: item.answer }} />
          </GlassAccordionContent>
        </GlassAccordionItem>
      ))}
    </GlassAccordion>
  );
}

export const islands = { Card, LinkButton, CopyButton, Faq } as const;
export type IslandName = keyof typeof islands;
