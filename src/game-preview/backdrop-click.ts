const tapSlop = 8;

export function onBackdropClick(surface: HTMLElement, dismiss: () => void) {
  let press: { pointerId: number; x: number; y: number } | undefined;

  function moved(event: MouseEvent) {
    return press !== undefined && Math.hypot(event.clientX - press.x, event.clientY - press.y) > tapSlop;
  }

  surface.addEventListener("pointerdown", (event) => {
    press = event.isPrimary && event.button === 0 && event.target === surface
      ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
      : undefined;
  });

  surface.addEventListener("pointermove", (event) => {
    if (event.pointerId === press?.pointerId && moved(event)) press = undefined;
  });
  surface.addEventListener("pointercancel", () => { press = undefined; });
  surface.addEventListener("pointerleave", (event) => {
    if (event.buttons) press = undefined;
  });

  surface.addEventListener("click", (event) => {
    const tapped = press !== undefined && event.detail > 0 && event.target === surface && !moved(event);
    press = undefined;
    if (tapped) dismiss();
  });
}
