import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// Profile pictures live in the private "avatars" bucket under <userId>/; profiles.avatar_url stores the object path.
const EVT = "dl-avatar";
const urlCache = new Map<string, string>();

export async function avatarSrc(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const hit = urlCache.get(path); if (hit) return hit;
  const { data } = await supabase.storage.from("avatars").createSignedUrl(path, 60 * 60 * 24 * 7);
  if (data?.signedUrl) urlCache.set(path, data.signedUrl);
  return data?.signedUrl ?? null;
}

export async function uploadAvatar(userId: string, file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("type");
  if (file.size > 2 * 1024 * 1024) throw new Error("size");
  const path = `${userId}/avatar-${Date.now()}.${file.type.split("/")[1]}`;
  const up = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: true });
  if (up.error) throw up.error;
  const { error } = await supabase.from("profiles").update({ avatar_url: path }).eq("id", userId);
  if (error) throw error;
  window.dispatchEvent(new CustomEvent(EVT, { detail: path }));
  return path;
}

/** Signed URL for the user's picture; follows uploads made elsewhere on the page. */
export function useAvatar(initial: string | null | undefined): string | null {
  const [path, setPath] = useState(initial ?? null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { setPath(initial ?? null); }, [initial]);
  useEffect(() => { const f = (e: Event) => setPath((e as CustomEvent<string>).detail); window.addEventListener(EVT, f); return () => window.removeEventListener(EVT, f); }, []);
  useEffect(() => { let on = true; void avatarSrc(path).then(u => { if (on) setSrc(u); }); return () => { on = false; }; }, [path]);
  return src;
}
