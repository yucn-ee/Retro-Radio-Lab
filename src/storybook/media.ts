const art = import.meta.glob<string>("./assets/art/*.{webp,png,jpg}", { eager: true, query: "?url", import: "default" });
const audio = import.meta.glob<string>("./assets/audio/*.ogg", { eager: true, query: "?url", import: "default" });

export function artworkUrl(name: string) {
  return art[`./assets/art/${name}.webp`] ?? art[`./assets/art/${name}.png`] ?? art[`./assets/art/${name}.jpg`];
}

export function audioUrl(name: string) {
  return audio[`./assets/audio/${name}.ogg`];
}
