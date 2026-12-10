import { useCallback, useEffect, useRef, useState } from "react";
import { networkApi, networkError } from "./client";
import type { NetworkList, NetworkPost } from "./types";

// One request at a time, with cursors scoped to the current feed and actor.
// Switching tabs/companies cancels old work, even during an automatic load.
export function useInfinitePosts(
  query: string,
  revision: number,
  actor: string,
) {
  const key = `${actor}:${revision}:${query}`;
  const currentKey = useRef(key);
  currentKey.current = key;
  const request = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const cursor = useRef<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const [posts, setPosts] = useState<NetworkPost[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (append = false) => {
      if (append && (pending.current || !cursor.current)) return;
      if (!append) {
        request.current?.abort();
        cursor.current = null;
        setNextCursor(null);
        setPosts([]);
      }
      const pageCursor = append ? cursor.current : null;
      const controller = new AbortController();
      request.current = controller;
      pending.current = true;
      append ? setMore(true) : setLoading(true);
      setError("");
      try {
        const data = await networkApi<NetworkList<NetworkPost>>(
          `/posts?${query}${pageCursor ? `&cursor=${encodeURIComponent(pageCursor)}` : ""}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted || currentKey.current !== key) return;
        if (pageCursor && data.next_cursor === pageCursor)
          throw new Error(
            "The next posts could not be loaded. Please try again.",
          );
        setPosts((old) => {
          const combined = append ? [...old, ...data.items] : data.items;
          const grouped =
            !new URLSearchParams(query).has("project_id") &&
            !new URLSearchParams(query).has("saved") &&
            !new URLSearchParams(query).has("media");
          const unique = new Map<string, NetworkPost>();
          for (const post of combined) {
            const id =
              grouped && post.project_id
                ? `project:${post.project_id}`
                : post.id;
            const previous = unique.get(id);
            if (!previous || (post.sequence || 0) >= (previous.sequence || 0))
              unique.set(id, post);
          }
          return [...unique.values()];
        });
        cursor.current = data.next_cursor;
        setNextCursor(data.next_cursor);
      } catch (e) {
        if (!controller.signal.aborted && currentKey.current === key)
          setError(networkError(e));
      } finally {
        if (!controller.signal.aborted && currentKey.current === key) {
          pending.current = false;
          setLoading(false);
          setMore(false);
        }
      }
    },
    [query, key],
  );

  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);

  useEffect(() => {
    const target = sentinel.current;
    if (!target || loading || more || error || !nextCursor) return;
    // Network scrolls inside its middle column on desktop, and in the document
    // on phones. Observe the actual scrolling surface in either layout.
    let root = target.parentElement;
    while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY))
      root = root.parentElement;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void load(true);
      },
      { root, rootMargin: "600px 0px", threshold: 0 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [load, loading, more, error, nextCursor]);

  return { posts, loading, more, error, nextCursor, sentinel, load };
}
