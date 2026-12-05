"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const groups = [
  { title: "Operatività", links: [
    { href: "/", label: "Home", icon: "⌂" },
    { href: "/radar", label: "Radar", icon: "◎" },
    { href: "/opportunita-mondo", label: "Opportunità mondo", icon: "↗" },
    { href: "/recupero-paper", label: "PAPER privato", icon: "▤" },
    { href: "/paper-mondo", label: "PAPER mondo", icon: "◉" },
    { href: "/analytics", label: "Analytics", icon: "▥" },
    { href: "/performance", label: "Risultati", icon: "▥" },
    { href: "/portfolio", label: "Portafoglio", icon: "▦" },
    { href: "/decisioni", label: "Compra / Vendi", icon: "⇄" },
    { href: "/proposte", label: "Sì / No", icon: "✓" },
  ]},
  { title: "Intelligence", links: [
    { href: "/analista", label: "IA Fenice", icon: "◇" },
    { href: "/mercati", label: "Mercati", icon: "◷" },
    { href: "/europe", label: "Europa", icon: "◉" },
    { href: "/global", label: "Mondo", icon: "◉" },
    { href: "/dossier", label: "Dossier", icon: "▤" },
    { href: "/memos", label: "Memo IC", icon: "▤" },
    { href: "/discovery", label: "Scoperte", icon: "◎" },
    { href: "/data-hub", label: "Dati", icon: "▦" },
  ]},
  { title: "Controllo", links: [
    { href: "/brokers", label: "Broker", icon: "▣" },
    { href: "/readiness", label: "Sicurezza", icon: "◆" },
  ]},
];
const mobile = [
  { href: "/", label: "Home", icon: "⌂" },
  { href: "/radar", label: "Radar", icon: "◎" },
  { href: "/recupero-paper", label: "PAPER", icon: "▤" },
  { href: "/analytics", label: "Analytics", icon: "▥" },
];

function MenuGroups({ close }: { close?: () => void }) {
  const pathname = usePathname();
  return groups.map(group => (
    <section key={group.title} className="fenice-nav-group">
      <h2>{group.title}</h2>
      {group.links.map(item => (
        <Link key={item.href} href={item.href} onClick={close} aria-current={item.href === pathname ? "page" : undefined} className="fenice-nav-item">
          <span aria-hidden="true" className="fenice-nav-icon">{item.icon}</span>
          <span>{item.label}</span>
        </Link>
      ))}
    </section>
  ));
}

export default function CommandNavigation() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    function onOutside(event: PointerEvent) {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) setOpen(false);
    }
    const desktop = window.matchMedia("(min-width: 1024px)");
    function onResize(event: MediaQueryListEvent) { if (event.matches) setOpen(false); }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    desktop.addEventListener("change", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
      desktop.removeEventListener("change", onResize);
    };
  }, [open]);
  function closeMenu() { setOpen(false); trigger.current?.focus(); }
  return (
    <>
      <aside className="fenice-desktop-sidebar">
        <Link href="/" className="fenice-sidebar-brand" aria-label="Fenice, home">
          <span>FENICE</span>
          <small>ONE GLOBAL · CLASS 1</small>
        </Link>
        <nav aria-label="Navigazione principale desktop"><MenuGroups /></nav>
      </aside>
      <nav className="fenice-mobile-nav fenice-command-nav" aria-label="Navigazione principale mobile">
        {mobile.map(item => (
          <Link key={item.href} href={item.href} aria-current={item.href === pathname ? "page" : undefined} className="fenice-mobile-item">
            <span aria-hidden="true">{item.icon}</span><span>{item.label}</span>
          </Link>
        ))}
        <button ref={trigger} type="button" className="fenice-mobile-item" aria-expanded={open} aria-controls="fenice-mobile-menu" onClick={() => setOpen(value => !value)}>
          <span aria-hidden="true">☰</span><span>Menu</span>
        </button>
        <div ref={panel} id="fenice-mobile-menu" className="fenice-mobile-menu" hidden={!open}>
          <div className="fenice-menu-heading"><strong>Tutte le sezioni</strong><button type="button" onClick={closeMenu}>Chiudi ×</button></div>
          <MenuGroups close={() => setOpen(false)} />
        </div>
      </nav>
    </>
  );
}
