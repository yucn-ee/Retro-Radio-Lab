export function getElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Game preview is missing #${id}`);
  return element as T;
}
