import { useEffect, useRef } from "react";

const tooltipId = "action-tooltip";

export function ActionTooltip() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tip = ref.current;
    if (!tip) return;
    let active: HTMLElement | null = null;
    let timer: number | undefined;

    function action(target: EventTarget | null) {
      return target instanceof Element ? target.closest<HTMLElement>("button, a[href], select, [data-tooltip]") : null;
    }

    function hide() {
      clearTimeout(timer);
      if (active) {
        const remaining = active.getAttribute("aria-describedby")?.split(/\s+/).filter((id) => id !== tooltipId).join(" ");
        if (remaining) active.setAttribute("aria-describedby", remaining);
        else active.removeAttribute("aria-describedby");
      }
      if (tip?.matches(":popover-open")) tip.hidePopover();
      active = null;
    }

    function show(target: HTMLElement) {
      if (!tip || !target.isConnected || !target.getClientRects().length) return;
      const text = target.dataset.tooltip ?? target.getAttribute("aria-label") ?? target.textContent.trim();
      if (!text) return;
      active = target;
      tip.textContent = text;
      tip.showPopover();
      const rect = target.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.left + (rect.width - tip.offsetWidth) / 2, document.documentElement.clientWidth - tip.offsetWidth - 8));
      const top = rect.top >= tip.offsetHeight + 14 ? rect.top - tip.offsetHeight - 6 : rect.bottom + 6;
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
      target.setAttribute("aria-describedby", [target.getAttribute("aria-describedby"), tooltipId].filter(Boolean).join(" "));
    }

    function enter(event: PointerEvent) {
      if (event.pointerType === "touch") return;
      if (tip?.contains(event.target instanceof Node ? event.target : null)) {
        clearTimeout(timer);
        return;
      }
      const target = action(event.target);
      if (target === action(event.relatedTarget)) return;
      if (target && target === active) {
        clearTimeout(timer);
        return;
      }
      hide();
      if (target) timer = window.setTimeout(() => show(target), 250);
    }

    function leave(event: PointerEvent) {
      if (event.pointerType === "touch") return;
      const fromTip = event.target instanceof Node && tip?.contains(event.target);
      const target = action(event.target);
      if (!fromTip && (!target || target === action(event.relatedTarget))) return;
      clearTimeout(timer);
      timer = window.setTimeout(hide, 150);
    }

    function focus(event: FocusEvent) {
      hide();
      const target = action(event.target);
      if (target?.matches(":focus-visible")) show(target);
    }

    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") hide();
    }

    const events = new AbortController();
    const options = { signal: events.signal, capture: true };
    document.addEventListener("pointerover", enter, options);
    document.addEventListener("pointerout", leave, options);
    document.addEventListener("focusin", focus, options);
    document.addEventListener("focusout", hide, options);
    document.addEventListener("pointerdown", hide, options);
    document.addEventListener("click", hide, options);
    document.addEventListener("keydown", escape, options);
    document.addEventListener("scroll", hide, options);
    window.addEventListener("resize", hide, options);
    return () => { events.abort(); hide(); };
  }, []);

  return <div id={tooltipId} className="action-tooltip" role="tooltip" popover="manual" ref={ref} />;
}
