import { useEffect, useState } from "react";

type Kind = "info" | "success" | "error";
interface Item { id: number; text: string; kind: Kind }

let push: ((t: Item) => void) | null = null;
let seq = 0;

export function toast(text: string, kind: Kind = "info") {
  push?.({ id: ++seq, text, kind });
}

export function Toasts() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    push = (t) => {
      setItems((s) => [...s, t]);
      setTimeout(() => setItems((s) => s.filter((x) => x.id !== t.id)), t.kind === "error" ? 7000 : 3500);
    };
    return () => { push = null; };
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => setItems((s) => s.filter((x) => x.id !== t.id))}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
