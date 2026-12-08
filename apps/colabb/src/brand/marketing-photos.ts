const escape = (s: string) => s.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export function marketingPhoto(key: string, alt: string) {
  const name = ["roof", "detail", "planning", "craft"].includes(key) ? key : "roof";
  const sizes = "(max-width: 600px) 80vw, (max-width: 1100px) 45vw, 640px";
  return `<picture style="display:contents"><source type="image/avif" srcset="/brand/optimized/${name}-480.avif 480w, /brand/optimized/${name}-960.avif 960w" sizes="${sizes}"/><img src="/brand/optimized/${name}-960.webp" srcset="/brand/optimized/${name}-480.webp 480w, /brand/optimized/${name}-960.webp 960w" sizes="${sizes}" width="1536" height="1024" alt="${escape(alt)}" loading="${name === "roof" || name === "planning" ? "eager" : "lazy"}" ${name === "roof" ? 'fetchpriority="high"' : ''} decoding="async"/></picture>`;
}
